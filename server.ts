import dotenv from "dotenv";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const FASTAPI_HOST = "127.0.0.1";
const FASTAPI_PORT = Number(process.env.FASTAPI_PORT || 8001);
const IS_DEV =
  process.argv.includes("--dev") || process.env.NODE_ENV === "development";

const rootDir = process.cwd();
const venvPython = path.join(rootDir, ".venv", "bin", "python");
const uvBin = path.join(rootDir, ".pybin", "uv");

let fastapiProcess: ChildProcess | null = null;
let fastapiReady = false;
let shuttingDown = false;
let bootstrapPromise: Promise<string> | null = null;

function hasPythonDeps(pythonExe: string): boolean {
  if (!fs.existsSync(pythonExe) && pythonExe !== "python3") {
    return false;
  }
  const res = spawnSync(
    pythonExe,
    ["-c", "import fastapi, uvicorn, faiss, pypdf, docx, google.genai"],
    { cwd: rootDir, stdio: "ignore" }
  );
  return res.status === 0;
}

function runShell(cmd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("sh", ["-c", cmd], {
      cwd: rootDir,
      stdio: "inherit",
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed (${code}): ${cmd}`));
    });
    child.on("error", reject);
  });
}

async function ensurePythonEnv(): Promise<string> {
  if (hasPythonDeps(venvPython)) {
    return venvPython;
  }
  if (hasPythonDeps("python3")) {
    return "python3";
  }

  console.log("[fastapi] Bootstrapping Python virtual environment...");
  if (!fs.existsSync(uvBin)) {
    await runShell(
      `curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="${path.join(
        rootDir,
        ".pybin"
      )}" sh`
    );
  }
  await runShell(
    `"${uvBin}" venv "${path.join(rootDir, ".venv")}" --python python3 && "${uvBin}" pip install --python "${venvPython}" -r backend/requirements.txt`
  );
  return venvPython;
}

async function startFastApi(): Promise<void> {
  if (shuttingDown) return;

  if (!bootstrapPromise) {
    bootstrapPromise = ensurePythonEnv();
  }

  let pythonBin: string;
  try {
    pythonBin = await bootstrapPromise;
  } catch (err) {
    console.error("[fastapi] Failed to prepare Python environment:", err);
    bootstrapPromise = null;
    if (!shuttingDown) {
      setTimeout(() => void startFastApi(), 3000);
    }
    return;
  }

  fastapiReady = false;
  fastapiProcess = spawn(
    pythonBin,
    [
      "-m",
      "uvicorn",
      "backend.main:app",
      "--host",
      FASTAPI_HOST,
      "--port",
      String(FASTAPI_PORT),
    ],
    {
      cwd: rootDir,
      env: {
        ...process.env,
        PYTHONPATH: rootDir,
        PYTHONUNBUFFERED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  fastapiProcess.stdout?.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    if (text.includes("Application startup complete")) {
      fastapiReady = true;
    }
    process.stdout.write(`[fastapi] ${text}`);
  });

  fastapiProcess.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    if (text.includes("Application startup complete")) {
      fastapiReady = true;
    }
    process.stderr.write(`[fastapi] ${text}`);
  });

  fastapiProcess.on("exit", (code) => {
    fastapiProcess = null;
    fastapiReady = false;
    if (!shuttingDown) {
      console.error(`[fastapi] exited with code ${code}; restarting in 1s`);
      setTimeout(() => void startFastApi(), 1000);
    }
  });
}

async function waitForFastApi(timeoutMs = 25000): Promise<boolean> {
  if (fastapiReady) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise<boolean>((resolve) => {
      const req = http.get(
        {
          hostname: FASTAPI_HOST,
          port: FASTAPI_PORT,
          path: "/api/health",
          timeout: 800,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode === 200);
        }
      );
      req.on("error", () => resolve(false));
      req.on("timeout", () => {
        req.destroy();
        resolve(false);
      });
    });
    if (ok) {
      fastapiReady = true;
      return true;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

async function proxyApiToFastApi(
  req: express.Request,
  res: express.Response
): Promise<void> {
  if (!fastapiReady) {
    const ok = await waitForFastApi(25000);
    if (!ok && !res.headersSent) {
      res.status(503).json({
        detail: "Python FastAPI backend is still starting up. Please retry in a moment.",
      });
      return;
    }
  }

  const targetPath = req.originalUrl;
  const headers: http.OutgoingHttpHeaders = {
    ...req.headers,
    host: `${FASTAPI_HOST}:${FASTAPI_PORT}`,
  };

  const proxyReq = http.request(
    {
      hostname: FASTAPI_HOST,
      port: FASTAPI_PORT,
      path: targetPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    }
  );

  proxyReq.on("error", (err) => {
    if (!res.headersSent) {
      res.status(502).json({
        detail: `Python FastAPI backend is unavailable: ${err.message}`,
      });
    } else {
      res.end();
    }
  });

  req.pipe(proxyReq, { end: true });
}

async function main(): Promise<void> {
  // Start FastAPI in background without blocking port 3000 binding
  void startFastApi();

  const app = express();

  app.use("/api", (req, res) => {
    void proxyApiToFastApi(req, res);
  });

  if (IS_DEV) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(rootDir, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `RAG Notebook server running on http://0.0.0.0:${PORT} (${IS_DEV ? "dev" : "production"})`
    );
  });

  const shutdown = () => {
    shuttingDown = true;
    server.close();
    if (fastapiProcess) {
      fastapiProcess.kill("SIGTERM");
    }
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
