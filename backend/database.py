import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from backend.config import DEFAULT_MIN_SIMILARITY, DEFAULT_TOP_K


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class MetadataStore:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    id TEXT PRIMARY KEY,
                    filename TEXT NOT NULL,
                    file_type TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    page_count INTEGER NOT NULL,
                    chunk_count INTEGER NOT NULL,
                    char_count INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS chunks (
                    faiss_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    doc_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL,
                    page_number INTEGER NOT NULL,
                    text TEXT NOT NULL,
                    char_count INTEGER NOT NULL,
                    token_estimate INTEGER NOT NULL,
                    FOREIGN KEY (doc_id) REFERENCES documents(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_chunks_doc_id ON chunks(doc_id);

                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    conversation_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    citations_json TEXT,
                    grounded INTEGER DEFAULT 1,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_messages_conv_id ON messages(conversation_id);

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                """
            )
            defaults = {
                "top_k": str(DEFAULT_TOP_K),
                "min_similarity": str(DEFAULT_MIN_SIMILARITY),
                "response_style": "balanced",
            }
            for k, v in defaults.items():
                conn.execute(
                    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                    (k, v),
                )

    def insert_document(
        self,
        doc_id: str,
        filename: str,
        file_type: str,
        file_size: int,
        page_count: int,
        chunks: list[dict[str, Any]],
    ) -> tuple[dict[str, Any], list[int]]:
        now = utc_now_iso()
        char_count = sum(c["char_count"] for c in chunks)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO documents (id, filename, file_type, file_size, page_count, chunk_count, char_count, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (doc_id, filename, file_type, file_size, page_count, len(chunks), char_count, now),
            )
            faiss_ids: list[int] = []
            for chunk in chunks:
                cur = conn.execute(
                    """
                    INSERT INTO chunks (doc_id, chunk_index, page_number, text, char_count, token_estimate)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        doc_id,
                        chunk["chunk_index"],
                        chunk["page_number"],
                        chunk["text"],
                        chunk["char_count"],
                        chunk["token_estimate"],
                    ),
                )
                faiss_ids.append(int(cur.lastrowid))

        return (
            {
                "id": doc_id,
                "filename": filename,
                "file_type": file_type,
                "file_size": file_size,
                "page_count": page_count,
                "chunk_count": len(chunks),
                "char_count": char_count,
                "created_at": now,
            },
            faiss_ids,
        )

    def list_documents(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM documents ORDER BY created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def get_document(self, doc_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM documents WHERE id = ?", (doc_id,)
            ).fetchone()
            return dict(row) if row else None

    def get_document_chunks(self, doc_id: str) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.*, d.filename
                FROM chunks c
                JOIN documents d ON d.id = c.doc_id
                WHERE c.doc_id = ?
                ORDER BY c.chunk_index ASC
                """,
                (doc_id,),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_chunks_by_faiss_ids(self, faiss_ids: list[int]) -> dict[int, dict[str, Any]]:
        if not faiss_ids:
            return {}
        placeholders = ",".join("?" for _ in faiss_ids)
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT c.*, d.filename
                FROM chunks c
                JOIN documents d ON d.id = c.doc_id
                WHERE c.faiss_id IN ({placeholders})
                """,
                faiss_ids,
            ).fetchall()
            return {int(r["faiss_id"]): dict(r) for r in rows}

    def get_document_faiss_ids(self, doc_id: str) -> list[int]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT faiss_id FROM chunks WHERE doc_id = ?", (doc_id,)
            ).fetchall()
            return [int(r["faiss_id"]) for r in rows]

    def delete_document(self, doc_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
            return cur.rowcount > 0

    def total_chunk_count(self) -> int:
        with self._connect() as conn:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM chunks").fetchone()
            return int(row["cnt"]) if row else 0

    def create_conversation(self, conv_id: str, title: str) -> dict[str, Any]:
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
                (conv_id, title, now, now),
            )
        return {"id": conv_id, "title": title, "created_at": now, "updated_at": now}

    def list_conversations(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
                FROM conversations c
                ORDER BY c.updated_at DESC
                """
            ).fetchall()
            return [dict(r) for r in rows]

    def get_conversation(self, conv_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            conv = conn.execute(
                "SELECT * FROM conversations WHERE id = ?", (conv_id,)
            ).fetchone()
            if not conv:
                return None
            msgs = conn.execute(
                "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC",
                (conv_id,),
            ).fetchall()
            parsed_msgs = []
            for m in msgs:
                item = dict(m)
                item["citations"] = (
                    json.loads(item["citations_json"])
                    if item.get("citations_json")
                    else []
                )
                item["grounded"] = bool(item.get("grounded", 1))
                item.pop("citations_json", None)
                parsed_msgs.append(item)
            result = dict(conv)
            result["messages"] = parsed_msgs
            return result

    def add_message(
        self,
        msg_id: str,
        conversation_id: str,
        role: str,
        content: str,
        citations: list[dict[str, Any]] | None = None,
        grounded: bool = True,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        citations_json = json.dumps(citations or [])
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO messages (id, conversation_id, role, content, citations_json, grounded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (msg_id, conversation_id, role, content, citations_json, int(grounded), now),
            )
            conn.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?",
                (now, conversation_id),
            )
        return {
            "id": msg_id,
            "conversation_id": conversation_id,
            "role": role,
            "content": content,
            "citations": citations or [],
            "grounded": grounded,
            "created_at": now,
        }

    def delete_conversation(self, conv_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM conversations WHERE id = ?", (conv_id,))
            return cur.rowcount > 0

    def clear_conversations(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM conversations")

    def get_settings(self) -> dict[str, Any]:
        with self._connect() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
            raw = {r["key"]: r["value"] for r in rows}
            return {
                "top_k": int(raw.get("top_k", DEFAULT_TOP_K)),
                "min_similarity": float(raw.get("min_similarity", DEFAULT_MIN_SIMILARITY)),
                "response_style": raw.get("response_style", "balanced"),
            }

    def update_settings(
        self,
        top_k: int | None = None,
        min_similarity: float | None = None,
        response_style: str | None = None,
    ) -> dict[str, Any]:
        with self._connect() as conn:
            if top_k is not None:
                conn.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES ('top_k', ?)",
                    (str(max(1, min(12, top_k))),),
                )
            if min_similarity is not None:
                conn.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES ('min_similarity', ?)",
                    (str(max(0.0, min(0.95, min_similarity))),),
                )
            if response_style in {"concise", "balanced", "detailed", "quiz"}:
                conn.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES ('response_style', ?)",
                    (response_style,),
                )
        return self.get_settings()
