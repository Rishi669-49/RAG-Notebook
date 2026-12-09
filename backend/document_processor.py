import io
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import List

from docx import Document as DocxDocument
from pypdf import PdfReader

from backend.config import DEFAULT_CHUNK_OVERLAP, DEFAULT_CHUNK_SIZE


@dataclass
class PageText:
    page_number: int
    text: str


@dataclass
class TextChunk:
    chunk_index: int
    page_number: int
    text: str
    char_count: int
    token_estimate: int


def clean_extracted_text(raw_text: str) -> str:
    """Normalize unicode, heal hyphenated line breaks, and remove noisy whitespace."""
    if not raw_text:
        return ""

    text = unicodedata.normalize("NFKC", raw_text)
    # Remove null bytes and non-printable control chars except newline/tab
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)
    # Normalize CRLF / CR to LF
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    # Heal soft-hyphenated words split across lines (e.g., "photo-\nsynthesis" -> "photosynthesis")
    text = re.sub(r"([A-Za-z0-9])-\s*\n\s*([A-Za-z0-9])", r"\1\2", text)
    # Collapse spaces/tabs within lines
    text = re.sub(r"[ \t]+", " ", text)
    # Trim trailing spaces on each line
    text = "\n".join(line.strip() for line in text.split("\n"))
    # Join single line breaks inside paragraphs while preserving double newlines
    text = re.sub(r"(?<!\n)\n(?!\n)", " ", text)
    # Collapse 3+ newlines into double newlines
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_pages_from_bytes(file_bytes: bytes, filename: str) -> List[PageText]:
    """Extract cleaned page-level text from PDF, DOCX, TXT, or Markdown files."""
    ext = Path(filename).suffix.lower()

    if ext == ".pdf":
        reader = PdfReader(io.BytesIO(file_bytes))
        pages: List[PageText] = []
        for idx, page in enumerate(reader.pages, start=1):
            raw = page.extract_text() or ""
            cleaned = clean_extracted_text(raw)
            if cleaned:
                pages.append(PageText(page_number=idx, text=cleaned))
        return pages

    if ext == ".docx":
        doc = DocxDocument(io.BytesIO(file_bytes))
        paragraphs = [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]
        # Also include table text if present
        for table in doc.tables:
            for row in table.rows:
                row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
                if row_text:
                    paragraphs.append(row_text)
        cleaned = clean_extracted_text("\n\n".join(paragraphs))
        return [PageText(page_number=1, text=cleaned)] if cleaned else []

    if ext in {".txt", ".md"}:
        decoded = file_bytes.decode("utf-8", errors="replace")
        cleaned = clean_extracted_text(decoded)
        return [PageText(page_number=1, text=cleaned)] if cleaned else []

    raise ValueError(f"Unsupported file format '{ext}'. Please upload PDF, DOCX, TXT, or MD files.")


def _split_into_sentences(text: str) -> List[str]:
    """Split text into sentences/segments while keeping punctuation attached."""
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    units: List[str] = []
    for para in paragraphs:
        sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9(\[\"'])", para)
        for s in sentences:
            s = s.strip()
            if s:
                units.append(s)
    return units


def chunk_pages(
    pages: List[PageText],
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    chunk_overlap: int = DEFAULT_CHUNK_OVERLAP,
) -> List[TextChunk]:
    """Split cleaned pages into overlapping, sentence-aware chunks preserving page metadata."""
    if chunk_size < 100:
        raise ValueError("chunk_size must be at least 100 characters.")
    if chunk_overlap >= chunk_size:
        raise ValueError("chunk_overlap must be smaller than chunk_size.")

    chunks: List[TextChunk] = []
    global_index = 0

    for page in pages:
        sentences = _split_into_sentences(page.text)
        if not sentences:
            continue

        current_sentences: List[str] = []
        current_len = 0

        for sentence in sentences:
            # Handle oversized single sentence by hard-splitting cleanly on word boundaries
            if len(sentence) > chunk_size:
                if current_sentences:
                    chunk_text = " ".join(current_sentences).strip()
                    chunks.append(
                        TextChunk(
                            chunk_index=global_index,
                            page_number=page.page_number,
                            text=chunk_text,
                            char_count=len(chunk_text),
                            token_estimate=max(1, len(chunk_text) // 4),
                        )
                    )
                    global_index += 1
                    current_sentences = []
                    current_len = 0

                words = sentence.split()
                buf: List[str] = []
                buf_len = 0
                for word in words:
                    if buf_len + len(word) + 1 > chunk_size and buf:
                        part = " ".join(buf)
                        chunks.append(
                            TextChunk(
                                chunk_index=global_index,
                                page_number=page.page_number,
                                text=part,
                                char_count=len(part),
                                token_estimate=max(1, len(part) // 4),
                            )
                        )
                        global_index += 1
                        # Carry overlap words
                        overlap_words: List[str] = []
                        ov_len = 0
                        for w in reversed(buf):
                            if ov_len + len(w) + 1 > chunk_overlap:
                                break
                            overlap_words.insert(0, w)
                            ov_len += len(w) + 1
                        buf = overlap_words + [word]
                        buf_len = sum(len(w) + 1 for w in buf)
                    else:
                        buf.append(word)
                        buf_len += len(word) + 1
                if buf:
                    current_sentences = [" ".join(buf)]
                    current_len = len(current_sentences[0])
                continue

            projected = current_len + (1 if current_sentences else 0) + len(sentence)
            if projected > chunk_size and current_sentences:
                chunk_text = " ".join(current_sentences).strip()
                chunks.append(
                    TextChunk(
                        chunk_index=global_index,
                        page_number=page.page_number,
                        text=chunk_text,
                        char_count=len(chunk_text),
                        token_estimate=max(1, len(chunk_text) // 4),
                    )
                )
                global_index += 1

                # Build overlap tail from trailing sentences
                overlap_buf: List[str] = []
                ov_len = 0
                for prev in reversed(current_sentences):
                    if ov_len + len(prev) + 1 > chunk_overlap and overlap_buf:
                        break
                    overlap_buf.insert(0, prev)
                    ov_len += len(prev) + 1
                    if ov_len >= chunk_overlap:
                        break
                current_sentences = overlap_buf + [sentence]
                current_len = sum(len(s) for s in current_sentences) + max(0, len(current_sentences) - 1)
            else:
                current_sentences.append(sentence)
                current_len = projected

        if current_sentences:
            chunk_text = " ".join(current_sentences).strip()
            chunks.append(
                TextChunk(
                    chunk_index=global_index,
                    page_number=page.page_number,
                    text=chunk_text,
                    char_count=len(chunk_text),
                    token_estimate=max(1, len(chunk_text) // 4),
                )
            )
            global_index += 1

    return chunks
