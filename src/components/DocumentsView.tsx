import { useRef, useState, type DragEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { fetchDocumentChunks } from "../api";
import type { DocumentChunk, DocumentRecord } from "../types";

interface DocumentsViewProps {
  documents: DocumentRecord[];
  uploading: boolean;
  uploadError: string | null;
  onUploadFile: (file: File) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onAskAboutDocument: (doc: DocumentRecord) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsView({
  documents,
  uploading,
  uploadError,
  onUploadFile,
  onDeleteDocument,
  onAskAboutDocument,
}: DocumentsViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [chunksByDoc, setChunksByDoc] = useState<Record<string, DocumentChunk[]>>({});
  const [loadingChunksId, setLoadingChunksId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [chunksError, setChunksError] = useState<string | null>(null);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      await onUploadFile(file);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
  }

  async function toggleChunks(docId: string) {
    if (expandedDocId === docId) {
      setExpandedDocId(null);
      return;
    }
    setExpandedDocId(docId);
    setChunksError(null);
    if (!chunksByDoc[docId]) {
      setLoadingChunksId(docId);
      try {
        const res = await fetchDocumentChunks(docId);
        setChunksByDoc((prev) => ({ ...prev, [docId]: res.chunks }));
      } catch (err) {
        setChunksError(
          err instanceof Error ? err.message : "Failed to load document chunks."
        );
      } finally {
        setLoadingChunksId(null);
      }
    }
  }

  async function handleDelete(docId: string) {
    setDeletingId(docId);
    try {
      await onDeleteDocument(docId);
      if (expandedDocId === docId) {
        setExpandedDocId(null);
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="flex-1 flex flex-col px-4 md:px-8 pt-6 pb-10 max-w-4xl w-full mx-auto">
      <div className="mb-6">
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#202642] dark:text-[#f4f5ff] tracking-tight mb-1.5">
          My documents
        </h1>
        <p className="text-[14px] text-[#5e6886] dark:text-[#aeb2c5]">
          Upload PDFs, lecture notes, or text files. Each document is cleaned, split into overlapping chunks, embedded, and indexed in FAISS.
        </p>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`card-surface rounded-2xl border p-6 md:p-8 mb-6 transition-colors ${
          dragging
            ? "border-[#7885ff] bg-[#e5e8ff]/50 dark:bg-[#242841]"
            : ""
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.txt,.md,.docx"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = "";
          }}
          className="hidden"
        />

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-[#e5e8ff] dark:bg-[#5b54cf]/20 text-[#5864ca] dark:text-[#7885ff] grid place-items-center shrink-0">
              {uploading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Upload className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="font-display text-[16px] font-semibold text-[#202642] dark:text-[#f4f5ff]">
                {uploading ? "Processing and indexing document…" : "Upload study materials"}
              </h2>
              <p className="text-[13px] text-[#5e6886] dark:text-[#aeb2c5] mt-0.5">
                Drag and drop files here or browse from your device. Supports PDF, DOCX, TXT, and Markdown up to 25 MB.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="send-grad px-4 py-2.5 rounded-xl text-white text-[13px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-60 hover:opacity-95 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff]"
          >
            {uploading ? "Indexing…" : "Choose files"}
          </button>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="mt-4 px-3.5 py-2.5 rounded-lg border border-[#ba1a1a]/30 dark:border-[#ff5449]/35 bg-[#ba1a1a]/10 dark:bg-[#ff5449]/10 text-[#ba1a1a] dark:text-[#ff5449] text-[13px]"
          >
            {uploadError}
          </div>
        )}
      </div>

      {/* Indexed Documents List */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[13px] font-semibold text-[#5e6886] dark:text-[#aeb2c5]">
          Indexed sources ({documents.length})
        </h2>
      </div>

      {documents.length === 0 ? (
        <div className="card-surface rounded-2xl border p-8 text-center">
          <FileText className="w-8 h-8 text-[#65719a] dark:text-[#777d9c] mx-auto mb-3" />
          <p className="text-[14px] font-medium text-[#202642] dark:text-[#f4f5ff] mb-1">
            No study documents uploaded yet
          </p>
          <p className="text-[13px] text-[#5e6886] dark:text-[#aeb2c5]">
            Upload your first PDF or notes file above to build your searchable FAISS knowledge base.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {documents.map((doc) => {
            const isExpanded = expandedDocId === doc.id;
            const chunks = chunksByDoc[doc.id] || [];
            return (
              <div
                key={doc.id}
                className="card-surface rounded-2xl border overflow-hidden"
              >
                <div className="p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#e5e8ff] dark:bg-[#242841] text-[#5864ca] dark:text-[#7885ff] grid place-items-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-semibold text-[#202642] dark:text-[#f4f5ff] truncate">
                        {doc.filename}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#5e6886] dark:text-[#aeb2c5] mt-1 font-mono tabular-nums">
                        <span className="uppercase">{doc.file_type}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatBytes(doc.file_size)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {doc.page_count} {doc.page_count === 1 ? "page" : "pages"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{doc.chunk_count} chunks</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAskAboutDocument(doc)}
                      className="px-3 py-2 rounded-lg border border-[#dce5f6] dark:border-[#2f324a] bg-white/70 dark:bg-[#242841] text-[#202642] dark:text-[#f4f5ff] text-[12px] font-semibold hover:border-[#7885ff]/50 transition-colors whitespace-nowrap shrink-0"
                    >
                      Ask questions
                    </button>

                    <button
                      type="button"
                      onClick={() => void toggleChunks(doc.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#dce5f6] dark:border-[#2f324a] bg-white/70 dark:bg-[#242841] text-[#5e6886] dark:text-[#aeb2c5] hover:text-[#202642] dark:hover:text-[#f4f5ff] text-[12px] font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Chunks</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={deletingId === doc.id}
                      onClick={() => void handleDelete(doc.id)}
                      aria-label={`Delete ${doc.filename}`}
                      className="w-9 h-9 rounded-lg grid place-items-center text-[#5e6886] dark:text-[#aeb2c5] hover:text-[#ba1a1a] dark:hover:text-[#ff5449] hover:bg-[#ba1a1a]/10 dark:hover:bg-[#ff5449]/10 transition-colors disabled:opacity-50"
                    >
                      {deletingId === doc.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-[#dce5f6] dark:border-[#2f324a] bg-[#f5f8ff]/60 dark:bg-[#101321]/60 p-4 md:p-5">
                    {loadingChunksId === doc.id ? (
                      <div className="flex items-center gap-2 text-[13px] text-[#5e6886] dark:text-[#aeb2c5]">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Loading extracted chunks…</span>
                      </div>
                    ) : chunksError ? (
                      <p className="text-[13px] text-[#ba1a1a] dark:text-[#ff5449]">
                        {chunksError}
                      </p>
                    ) : (
                      <div className="flex flex-col gap-3 max-h-96 overflow-y-auto pr-1">
                        {chunks.map((chunk) => (
                          <div
                            key={chunk.faiss_id}
                            className="p-3.5 rounded-xl border border-[#dce5f6] dark:border-[#2f324a] bg-white/80 dark:bg-[#1c1f33]/80"
                          >
                            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#5864ca] dark:text-[#7885ff] mb-1.5">
                              <span>Chunk #{chunk.chunk_index + 1}</span>
                              <span aria-hidden="true">·</span>
                              <span>Page {chunk.page_number}</span>
                              <span aria-hidden="true">·</span>
                              <span>~{chunk.token_estimate} tokens</span>
                            </div>
                            <p className="text-[13px] leading-relaxed text-[#202642] dark:text-[#f4f5ff] whitespace-pre-wrap">
                              {chunk.text}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
