import json
from typing import Any, Callable

from pydantic import BaseModel, Field

from backend.config import LLM_MODEL
from backend.vector_store import FaissVectorStore, get_gemini_client


class RagStructuredResponse(BaseModel):
    answer: str = Field(
        description=(
            "The answer grounded strictly in the provided source passages. "
            "Include inline bracket citations like [1] or [2] corresponding to the source numbers."
        )
    )
    used_source_numbers: list[int] = Field(
        default_factory=list,
        description="1-based source numbers from the retrieved passages that directly support the answer.",
    )
    grounded: bool = Field(
        description=(
            "True if the uploaded sources contain enough evidence to answer the question; "
            "False if the question cannot be answered from the retrieved passages."
        )
    )
    insufficient_context_reason: str | None = Field(
        default=None,
        description="Brief explanation if grounded is False.",
    )


STYLE_INSTRUCTIONS = {
    "concise": "Keep the answer concise and direct using clear bullet points or short sentences.",
    "balanced": "Provide a clear, well-structured student-friendly explanation with key details and citations.",
    "detailed": "Provide a thorough, step-by-step explanation covering mechanisms, definitions, and nuances from the sources.",
    "quiz": "Turn the retrieved material into practice questions with an answer key grounded in the sources.",
}


def _build_prompt(
    question: str,
    retrieved: list[dict[str, Any]],
    history: list[dict[str, Any]] | None = None,
    response_style: str = "balanced",
) -> str:
    source_blocks = []
    for idx, item in enumerate(retrieved, start=1):
        source_blocks.append(
            f"[Source {idx}] File: {item['filename']} | Page {item['page_number']} | "
            f"Chunk #{item['chunk_index'] + 1} | Relevance: {item['score']:.2f}\n"
            f"{item['text']}"
        )

    history_block = ""
    if history:
        recent = history[-4:]
        turns = [
            f"{'Student' if m['role'] == 'user' else 'Tutor'}: {m['content']}"
            for m in recent
        ]
        history_block = "Recent conversation context:\n" + "\n".join(turns) + "\n\n"

    style_note = STYLE_INSTRUCTIONS.get(response_style, STYLE_INSTRUCTIONS["balanced"])

    return (
        f"{history_block}"
        f"Retrieved study material passages:\n"
        + "\n\n---\n\n".join(source_blocks)
        + f"\n\nStudent question: {question}\n\n"
        f"Style instruction: {style_note}"
    )


def _default_generate(prompt: str, system_instruction: str) -> RagStructuredResponse:
    import time

    client = get_gemini_client()
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            response = client.models.generate_content(
                model=LLM_MODEL,
                contents=prompt,
                config={
                    "system_instruction": system_instruction,
                    "response_mime_type": "application/json",
                    "response_schema": RagStructuredResponse,
                },
            )
            raw = (response.text or "").strip()
            data = json.loads(raw)
            return RagStructuredResponse.model_validate(data)
        except Exception as exc:
            last_exc = exc
            msg = str(exc).upper()
            if ("503" in msg or "UNAVAILABLE" in msg or "500" in msg) and attempt < 2:
                time.sleep(1.5 * (2**attempt))
                continue
            raise
    assert last_exc is not None
    raise last_exc


def run_rag_query(
    question: str,
    vector_store: FaissVectorStore,
    top_k: int = 5,
    min_similarity: float = 0.35,
    doc_ids: list[str] | None = None,
    history: list[dict[str, Any]] | None = None,
    response_style: str = "balanced",
    generate_fn: Callable[[str, str], RagStructuredResponse] | None = None,
) -> dict[str, Any]:
    total_indexed = vector_store.count()
    if total_indexed == 0:
        return {
            "answer": (
                "No study documents are indexed yet. Upload a PDF, DOCX, TXT, or Markdown file "
                "using the + button below or in My documents, then ask your question."
            ),
            "citations": [],
            "grounded": False,
            "insufficient_context_reason": "No documents uploaded.",
        }

    retrieved = vector_store.search(query=question, top_k=top_k, doc_ids=doc_ids)

    if not retrieved:
        return {
            "answer": (
                "I could not find any matching passages in the selected documents. "
                "Try broadening your document filter or uploading notes covering this topic."
            ),
            "citations": [],
            "grounded": False,
            "insufficient_context_reason": "No passages matched the selected document scope.",
        }

    top_score = retrieved[0]["score"]
    if top_score < min_similarity:
        return {
            "answer": (
                "I couldn't find enough relevant information in your uploaded study materials "
                "to answer that reliably (highest passage match score was "
                f"{top_score:.2f}, below the {min_similarity:.2f} grounding threshold). "
                "Please upload notes covering this topic or rephrase your question."
            ),
            "citations": [],
            "grounded": False,
            "insufficient_context_reason": (
                f"Top similarity {top_score:.2f} fell below threshold {min_similarity:.2f}."
            ),
        }

    # Keep passages above a relaxed secondary floor once at least one passage cleared min_similarity
    relevant = [r for r in retrieved if r["score"] >= max(0.20, min_similarity * 0.75)]
    if not relevant:
        relevant = [retrieved[0]]

    system_instruction = (
        "You are RAG Notebook, a strictly source-grounded study assistant. "
        "Answer the student's question ONLY using facts stated in the provided Retrieved Study Material Passages. "
        "Do NOT use outside knowledge, invent statistics, or extrapolate unstated claims. "
        "Cite your sources inline using bracketed numbers like [1], [2] matching [Source N]. "
        "If the provided passages do not contain the answer, set grounded=false and clearly explain "
        "what is missing from the uploaded documents instead of guessing."
    )

    prompt = _build_prompt(
        question=question,
        retrieved=relevant,
        history=history,
        response_style=response_style,
    )

    generator = generate_fn or _default_generate
    llm_result = generator(prompt, system_instruction)

    # Filter citations to those actually used by the model (or top passages if model omitted indices while grounded)
    used_nums = [
        n for n in llm_result.used_source_numbers if 1 <= n <= len(relevant)
    ]
    if llm_result.grounded and not used_nums:
        used_nums = [1]

    citations: list[dict[str, Any]] = []
    seen_nums: set[int] = set()
    for n in used_nums:
        if n in seen_nums:
            continue
        seen_nums.add(n)
        chunk = relevant[n - 1]
        snippet = chunk["text"][:320].strip()
        if len(chunk["text"]) > 320:
            snippet += "…"
        citations.append(
            {
                "source_number": n,
                "doc_id": chunk["doc_id"],
                "filename": chunk["filename"],
                "page_number": chunk["page_number"],
                "chunk_index": chunk["chunk_index"],
                "score": round(chunk["score"], 4),
                "snippet": snippet,
            }
        )

    return {
        "answer": llm_result.answer,
        "citations": citations if llm_result.grounded else [],
        "grounded": bool(llm_result.grounded),
        "insufficient_context_reason": llm_result.insufficient_context_reason,
    }
