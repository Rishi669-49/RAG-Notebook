from pathlib import Path
import os

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("RAG_DATA_DIR", BASE_DIR / "data"))
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "rag_notebook.db"
FAISS_INDEX_PATH = DATA_DIR / "faiss.index"

EMBEDDING_MODEL = "gemini-embedding-2"
EMBEDDING_DIM = 3072
LLM_MODEL = "gemini-4-hydrogen"

DEFAULT_CHUNK_SIZE = 850
DEFAULT_CHUNK_OVERLAP = 150
DEFAULT_TOP_K = 5
DEFAULT_MIN_SIMILARITY = 0.35

ALLOWED_EXTENSIONS = {".pdf", ".txt", ".md", ".docx"}
MAX_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB


def ensure_data_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
