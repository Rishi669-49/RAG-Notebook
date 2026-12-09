from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
import uuid

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from backend.config import (
    ALLOWED_EXTENSIONS,
    DB_PATH,
    EMBEDDING_DIM,
    FAISS_INDEX_PATH,
    MAX_UPLOAD_BYTES,
    UPLOAD_DIR,
    ensure_data_dirs,
)
from backend.database import MetadataStore
from backend.document_processor import chunk_pages, extract_pages_from_bytes
from backend.rag_pipeline import run_rag_query
from backend.vector_store import FaissVectorStore


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    conversation_id: str | None = None
    document_ids: list[str] | None = None
    top_k: int | None = Field(default=None, ge=1, le=12)
    min_similarity: float | None = Field(default=None, ge=0.0, le=0.95)
    response_style: str | None = None


class SettingsUpdateRequest(BaseModel):
    top_k: int | None = Field(default=None, ge=1, le=12)
    min_similarity: float | None = Field(default=None, ge=0.0, le=0.95)
    response_style: str | None = None


def create_app(
    db_path: Path = DB_PATH,
    index_path: Path = FAISS_INDEX_PATH,
    upload_dir: Path = UPLOAD_DIR,
    embed_fn: Any = None,
    generate_fn: Any = None,
) -> FastAPI:
    ensure_data_dirs()
    upload_dir.mkdir(parents=True, exist_ok=True)
    metadata_store = MetadataStore(db_path)
    vector_store = FaissVectorStore(
        index_path=index_path,
        metadata_store=metadata_store,
        dim=EMBEDDING_DIM,
        embed_fn=embed_fn,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield

    app = FastAPI(title="RAG Notebook API", version="1.0.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.metadata_store = metadata_store
    app.state.vector_store = vector_store

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        docs = metadata_store.list_documents()
        return {
            "status": "ok",
            "documents_count": len(docs),
            "chunks_count": metadata_store.total_chunk_count(),
            "faiss_vectors": vector_store.count(),
            "embedding_dim": EMBEDDING_DIM,
        }

    @app.get("/api/documents")
    def list_documents() -> dict[str, Any]:
        return {"documents": metadata_store.list_documents()}

    @app.post("/api/documents/upload")
    async def upload_document(file: UploadFile = File(...)) -> dict[str, Any]:
        filename = Path(file.filename or "document.txt").name
        ext = Path(filename).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{ext}'. Supported formats: PDF, DOCX, TXT, MD.",
            )

        file_bytes = await file.read()
        if not file_bytes:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        if len(file_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="File exceeds the 25 MB upload limit.",
            )

        try:
            pages = extract_pages_from_bytes(file_bytes, filename)
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Failed to read {filename}: {exc}",
            ) from exc

        if not pages:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"No selectable text could be extracted from {filename}. "
                    "If this is a scanned image PDF, please upload a text-based PDF or notes file."
                ),
            )

        chunks = chunk_pages(pages)
        if not chunks:
            raise HTTPException(
                status_code=422,
                detail=f"{filename} did not produce any usable text chunks.",
            )

        doc_id = str(uuid.uuid4())
        stored_path = upload_dir / f"{doc_id}_{filename}"
        stored_path.write_bytes(file_bytes)

        chunk_dicts = [
            {
                "chunk_index": c.chunk_index,
                "page_number": c.page_number,
                "text": c.text,
                "char_count": c.char_count,
                "token_estimate": c.token_estimate,
            }
            for c in chunks
        ]

        doc_record, faiss_ids = metadata_store.insert_document(
            doc_id=doc_id,
            filename=filename,
            file_type=ext.lstrip("."),
            file_size=len(file_bytes),
            page_count=len(pages),
            chunks=chunk_dicts,
        )

        try:
            vector_store.add_chunks(faiss_ids, [c.text for c in chunks])
        except Exception as exc:
            # Roll back metadata and stored file if embedding/FAISS insertion fails
            metadata_store.delete_document(doc_id)
            if stored_path.exists():
                stored_path.unlink()
            raise HTTPException(
                status_code=502,
                detail=f"Embedding failed while indexing {filename}: {exc}",
            ) from exc

        return {
            "document": doc_record,
            "preview_chunks": metadata_store.get_document_chunks(doc_id)[:3],
        }

    @app.get("/api/documents/{doc_id}/chunks")
    def get_document_chunks(doc_id: str) -> dict[str, Any]:
        doc = metadata_store.get_document(doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        return {
            "document": doc,
            "chunks": metadata_store.get_document_chunks(doc_id),
        }

    @app.delete("/api/documents/{doc_id}")
    def delete_document(doc_id: str) -> dict[str, Any]:
        doc = metadata_store.get_document(doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")

        faiss_ids = metadata_store.get_document_faiss_ids(doc_id)
        vector_store.remove_ids(faiss_ids)
        metadata_store.delete_document(doc_id)

        for p in upload_dir.glob(f"{doc_id}_*"):
            if p.exists():
                p.unlink()

        return {"deleted": True, "id": doc_id}

    @app.get("/api/conversations")
    def list_conversations() -> dict[str, Any]:
        return {"conversations": metadata_store.list_conversations()}

    @app.get("/api/conversations/{conv_id}")
    def get_conversation(conv_id: str) -> dict[str, Any]:
        conv = metadata_store.get_conversation(conv_id)
        if not conv:
            raise HTTPException(status_code=404, detail="Conversation not found.")
        return conv

    @app.delete("/api/conversations/{conv_id}")
    def delete_conversation(conv_id: str) -> dict[str, Any]:
        if not metadata_store.delete_conversation(conv_id):
            raise HTTPException(status_code=404, detail="Conversation not found.")
        return {"deleted": True, "id": conv_id}

    @app.delete("/api/conversations")
    def clear_conversations() -> dict[str, Any]:
        metadata_store.clear_conversations()
        return {"cleared": True}

    @app.get("/api/settings")
    def get_settings() -> dict[str, Any]:
        return metadata_store.get_settings()

    @app.put("/api/settings")
    def update_settings(payload: SettingsUpdateRequest) -> dict[str, Any]:
        return metadata_store.update_settings(
            top_k=payload.top_k,
            min_similarity=payload.min_similarity,
            response_style=payload.response_style,
        )

    @app.post("/api/chat")
    def chat(payload: ChatRequest) -> dict[str, Any]:
        question = payload.question.strip()
        if not question:
            raise HTTPException(status_code=400, detail="Question cannot be empty.")

        settings = metadata_store.get_settings()
        top_k = payload.top_k if payload.top_k is not None else settings["top_k"]
        min_sim = (
            payload.min_similarity
            if payload.min_similarity is not None
            else settings["min_similarity"]
        )
        style = payload.response_style or settings["response_style"]

        conv_id = payload.conversation_id
        history: list[dict[str, Any]] = []
        if conv_id:
            existing = metadata_store.get_conversation(conv_id)
            if existing:
                history = existing["messages"]
            else:
                title = question[:60] + ("…" if len(question) > 60 else "")
                metadata_store.create_conversation(conv_id, title)
        else:
            conv_id = str(uuid.uuid4())
            title = question[:60] + ("…" if len(question) > 60 else "")
            metadata_store.create_conversation(conv_id, title)

        user_msg = metadata_store.add_message(
            msg_id=str(uuid.uuid4()),
            conversation_id=conv_id,
            role="user",
            content=question,
        )

        try:
            rag_result = run_rag_query(
                question=question,
                vector_store=vector_store,
                top_k=top_k,
                min_similarity=min_sim,
                doc_ids=payload.document_ids,
                history=history,
                response_style=style,
                generate_fn=generate_fn,
            )
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Failed to generate grounded response: {exc}",
            ) from exc

        assistant_msg = metadata_store.add_message(
            msg_id=str(uuid.uuid4()),
            conversation_id=conv_id,
            role="assistant",
            content=rag_result["answer"],
            citations=rag_result["citations"],
            grounded=rag_result["grounded"],
        )

        return {
            "conversation_id": conv_id,
            "user_message": user_msg,
            "assistant_message": assistant_msg,
            "grounded": rag_result["grounded"],
            "insufficient_context_reason": rag_result["insufficient_context_reason"],
        }

    return app


app = create_app()
