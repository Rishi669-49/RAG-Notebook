import os
import threading
from pathlib import Path
from typing import Any, Callable, Sequence

import faiss
import numpy as np
from google import genai

from backend.config import EMBEDDING_DIM, EMBEDDING_MODEL
from backend.database import MetadataStore


def get_gemini_client() -> genai.Client:
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets."
        )
    return genai.Client(
        api_key=api_key,
        http_options={"headers": {"User-Agent": "aistudio-build"}},
    )


def _l2_normalize(vectors: np.ndarray) -> np.ndarray:
    if vectors.size == 0:
        return vectors
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    return (vectors / norms).astype("float32")


class FaissVectorStore:
    def __init__(
        self,
        index_path: Path,
        metadata_store: MetadataStore,
        dim: int = EMBEDDING_DIM,
        embed_fn: Callable[[Sequence[str]], np.ndarray] | None = None,
    ):
        self.index_path = index_path
        self.metadata_store = metadata_store
        self.dim = dim
        self._embed_fn = embed_fn
        self._lock = threading.RLock()
        self.index = self._load_or_create_index()

    def _create_empty_index(self) -> faiss.IndexIDMap2:
        base = faiss.IndexFlatIP(self.dim)
        return faiss.IndexIDMap2(base)

    def _load_or_create_index(self) -> faiss.IndexIDMap2:
        if self.index_path.exists():
            loaded = faiss.read_index(str(self.index_path))
            if loaded.d == self.dim:
                return loaded
        return self._create_empty_index()

    def _save_index(self) -> None:
        self.index_path.parent.mkdir(parents=True, exist_ok=True)
        faiss.write_index(self.index, str(self.index_path))

    def embed_texts(self, texts: Sequence[str], batch_size: int = 32) -> np.ndarray:
        if not texts:
            return np.zeros((0, self.dim), dtype="float32")

        if self._embed_fn is not None:
            raw = self._embed_fn(texts)
            arr = np.asarray(raw, dtype="float32")
            if arr.ndim == 1:
                arr = arr.reshape(1, -1)
            return _l2_normalize(arr)

        client = get_gemini_client()
        all_vectors: list[list[float]] = []

        import time

        for i in range(0, len(texts), batch_size):
            batch = list(texts[i : i + batch_size])
            content_items = [{"parts": [{"text": t}]} for t in batch]
            response = None
            last_exc: Exception | None = None
            for attempt in range(3):
                try:
                    response = client.models.embed_content(
                        model=EMBEDDING_MODEL,
                        contents=content_items,
                    )
                    break
                except Exception as exc:
                    last_exc = exc
                    msg = str(exc).upper()
                    if ("503" in msg or "UNAVAILABLE" in msg or "500" in msg) and attempt < 2:
                        time.sleep(1.5 * (2**attempt))
                        continue
                    raise
            if response is None and last_exc is not None:
                raise last_exc
            if not response or not response.embeddings or len(response.embeddings) != len(batch):
                got = len(response.embeddings) if response and response.embeddings else 0
                raise RuntimeError(
                    f"Embedding API returned {got} vectors for {len(batch)} chunks."
                )
            for emb in response.embeddings:
                all_vectors.append(list(emb.values))

        arr = np.asarray(all_vectors, dtype="float32")
        return _l2_normalize(arr)

    def add_chunks(self, faiss_ids: list[int], texts: list[str]) -> int:
        if not faiss_ids or not texts:
            return 0
        if len(faiss_ids) != len(texts):
            raise ValueError("faiss_ids and texts length mismatch.")

        vectors = self.embed_texts(texts)
        ids_arr = np.asarray(faiss_ids, dtype="int64")

        with self._lock:
            self.index.add_with_ids(vectors, ids_arr)
            self._save_index()
        return len(faiss_ids)

    def remove_ids(self, faiss_ids: list[int]) -> None:
        if not faiss_ids:
            return
        ids_arr = np.asarray(faiss_ids, dtype="int64")
        with self._lock:
            self.index.remove_ids(ids_arr)
            self._save_index()

    def search(
        self,
        query: str,
        top_k: int = 5,
        doc_ids: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        with self._lock:
            total = int(self.index.ntotal)
            if total == 0:
                return []

            query_vec = self.embed_texts([query])
            # Oversample when filtering by document IDs so we still gather enough candidates
            fetch_k = min(total, max(top_k * 5, 25)) if doc_ids else min(total, top_k)
            scores, ids = self.index.search(query_vec, fetch_k)

        candidate_ids = [int(i) for i in ids[0] if i != -1]
        if not candidate_ids:
            return []

        chunk_map = self.metadata_store.get_chunks_by_faiss_ids(candidate_ids)
        allowed_docs = set(doc_ids) if doc_ids else None

        results: list[dict[str, Any]] = []
        for score, fid in zip(scores[0], ids[0]):
            fid_int = int(fid)
            if fid_int == -1:
                continue
            chunk = chunk_map.get(fid_int)
            if not chunk:
                continue
            if allowed_docs is not None and chunk["doc_id"] not in allowed_docs:
                continue
            results.append(
                {
                    "faiss_id": fid_int,
                    "doc_id": chunk["doc_id"],
                    "filename": chunk["filename"],
                    "chunk_index": chunk["chunk_index"],
                    "page_number": chunk["page_number"],
                    "text": chunk["text"],
                    "score": float(score),
                }
            )
            if len(results) >= top_k:
                break

        return results

    def count(self) -> int:
        with self._lock:
            return int(self.index.ntotal)
