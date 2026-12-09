import math
from pathlib import Path
from typing import Sequence

import numpy as np
from fastapi.testclient import TestClient

from backend.config import EMBEDDING_DIM
from backend.document_processor import chunk_pages, clean_extracted_text, extract_pages_from_bytes
from backend.main import create_app
from backend.rag_pipeline import RagStructuredResponse


def _make_minimal_pdf(pages_text: list[str]) -> bytes:
    """Build a valid minimal multi-page PDF without external dependencies."""
    objects: list[bytes] = []

    # 1: Catalog, 2: Pages
    page_ids = []
    content_ids = []
    font_id = 3 + len(pages_text) * 2

    for i in range(len(pages_text)):
        page_ids.append(3 + i * 2)
        content_ids.append(4 + i * 2)

    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    kids = " ".join(f"{pid} 0 R" for pid in page_ids).encode("ascii")
    objects.append(b"<< /Type /Pages /Kids [ " + kids + f" ] /Count {len(pages_text)} >>".encode("ascii"))

    for idx, text in enumerate(pages_text):
        escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
        page_obj = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Contents {content_ids[idx]} 0 R /Resources << /Font << /F1 {font_id} 0 R >> >> >>"
        ).encode("ascii")
        content_obj = (
            f"<< /Length {len(stream)} >>\nstream\n".encode("ascii")
            + stream
            + b"\nendstream"
        )
        objects.append(page_obj)
        objects.append(content_obj)

    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    buf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj_num, obj_body in enumerate(objects, start=1):
        offsets.append(len(buf))
        buf.extend(f"{obj_num} 0 obj\n".encode("ascii"))
        buf.extend(obj_body)
        buf.extend(b"\nendobj\n")

    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    buf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(buf)


def _deterministic_embed(texts: Sequence[str]) -> np.ndarray:
    """Topic-aligned deterministic embeddings for reproducible retrieval tests."""
    keywords = [
        ("mitochondria", "atp", "cellular", "respiration", "cell", "organelle"),
        ("photosynthesis", "chloroplast", "chlorophyll", "sunlight", "glucose"),
        ("newton", "gravity", "force", "mass", "acceleration", "physics"),
        ("faiss", "vector", "embedding", "cosine", "retrieval", "rag"),
    ]
    vectors = np.zeros((len(texts), EMBEDDING_DIM), dtype="float32")
    for row_idx, text in enumerate(texts):
        lower = text.lower()
        for dim_idx, group in enumerate(keywords):
            hits = sum(1 for kw in group if kw in lower)
            if hits:
                vectors[row_idx, dim_idx] = float(hits)
        # Small hash-based fallback signal in higher dims so distinct texts aren't zero
        if np.linalg.norm(vectors[row_idx]) == 0:
            for ch_idx, ch in enumerate(lower[:64]):
                slot = 16 + (ord(ch) + ch_idx) % (EMBEDDING_DIM - 16)
                vectors[row_idx, slot] += 0.05
            # Keep orthogonal to main topic dims
            vectors[row_idx, 15] = 0.5 / math.sqrt(1.0)
    return vectors


def _mock_generate(prompt: str, _system_instruction: str) -> RagStructuredResponse:
    if "mitochondria" in prompt.lower() or "atp" in prompt.lower():
        return RagStructuredResponse(
            answer="Mitochondria generate most of the cell's ATP during cellular respiration [1].",
            used_source_numbers=[1],
            grounded=True,
        )
    return RagStructuredResponse(
        answer="The retrieved passages do not contain information to answer this question.",
        used_source_numbers=[],
        grounded=False,
        insufficient_context_reason="Topic not covered in uploaded sources.",
    )


def test_text_cleaning_and_chunking():
    raw = "Photo-\nsynthesis   converts\tlight into\nchemical energy.\n\n\n\nChloroplasts contain chlorophyll."
    cleaned = clean_extracted_text(raw)
    assert "Photosynthesis converts light into chemical energy." in cleaned
    assert "Chloroplasts contain chlorophyll." in cleaned

    pdf_bytes = _make_minimal_pdf([
        "Mitochondria produce ATP energy for cellular respiration. Every eukaryotic cell relies on ATP.",
        "Newton's second law states that force equals mass times acceleration in classical physics.",
    ])
    pages = extract_pages_from_bytes(pdf_bytes, "biology_notes.pdf")
    assert len(pages) == 2
    assert pages[0].page_number == 1
    assert pages[1].page_number == 2

    chunks = chunk_pages(pages, chunk_size=120, chunk_overlap=20)
    assert len(chunks) >= 2
    assert chunks[0].page_number == 1
    assert chunks[-1].page_number == 2


def test_upload_rag_citations_and_hallucination_guard(tmp_path: Path):
    app = create_app(
        db_path=tmp_path / "test.db",
        index_path=tmp_path / "test.index",
        upload_dir=tmp_path / "uploads",
        embed_fn=_deterministic_embed,
        generate_fn=_mock_generate,
    )
    client = TestClient(app)

    # 1. Empty index check
    empty_chat = client.post("/api/chat", json={"question": "What do mitochondria produce?"})
    assert empty_chat.status_code == 200
    assert empty_chat.json()["grounded"] is False
    assert empty_chat.json()["assistant_message"]["citations"] == []

    # 2. Upload multi-page PDF
    pdf_bytes = _make_minimal_pdf([
        "Mitochondria are organelles that generate ATP through cellular respiration.",
        "Chloroplasts perform photosynthesis using sunlight and chlorophyll.",
    ])
    upload_res = client.post(
        "/api/documents/upload",
        files={"file": ("cell_biology.pdf", pdf_bytes, "application/pdf")},
    )
    assert upload_res.status_code == 200
    doc = upload_res.json()["document"]
    assert doc["filename"] == "cell_biology.pdf"
    assert doc["page_count"] == 2
    assert doc["chunk_count"] >= 2

    # 3. Grounded question with citation verification
    chat_res = client.post(
        "/api/chat",
        json={"question": "How do mitochondria produce ATP?"},
    )
    assert chat_res.status_code == 200
    payload = chat_res.json()
    assert payload["grounded"] is True
    assert "[1]" in payload["assistant_message"]["content"]
    citations = payload["assistant_message"]["citations"]
    assert len(citations) == 1
    assert citations[0]["filename"] == "cell_biology.pdf"
    assert citations[0]["page_number"] == 1
    assert citations[0]["score"] >= 0.35

    # 4. Out-of-scope / hallucination guard test
    off_topic = client.post(
        "/api/chat",
        json={"question": "Who won the 1998 FIFA World Cup final?"},
    )
    assert off_topic.status_code == 200
    off_data = off_topic.json()
    assert off_data["grounded"] is False
    assert off_data["assistant_message"]["citations"] == []

    # 5. Document deletion cleans up FAISS and SQLite
    del_res = client.delete(f"/api/documents/{doc['id']}")
    assert del_res.status_code == 200
    health = client.get("/api/health").json()
    assert health["documents_count"] == 0
    assert health["faiss_vectors"] == 0
