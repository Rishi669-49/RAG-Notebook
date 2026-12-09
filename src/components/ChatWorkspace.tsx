import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertCircle,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  HelpCircle,
  Loader2,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import type { ChatMessage, Citation, DocumentRecord } from "../types";

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  documents: DocumentRecord[];
  selectedDocId: string | null;
  onSelectDocId: (docId: string | null) => void;
  sending: boolean;
  uploading: boolean;
  uploadNotice: { type: "success" | "error"; text: string } | null;
  chatError: string | null;
  onSendQuestion: (question: string) => Promise<void>;
  onUploadFile: (file: File) => Promise<void>;
  onOpenDocuments: () => void;
}

const STUDY_SHORTCUTS = [
  {
    title: "Summarise notes",
    description: "Turn long chapters into clear, short revision notes.",
    prompt: "Summarise my uploaded notes into clear, short revision points.",
    icon: BookOpen,
  },
  {
    title: "Explain a topic",
    description: "Understand difficult ideas in simple words.",
    prompt: "Explain the main topic in my notes in simple words, step by step.",
    icon: Sparkles,
  },
  {
    title: "Test my knowledge",
    description: "Practise with questions based on your materials.",
    prompt: "Create a 5-question practice quiz with answers from my uploaded study materials.",
    icon: HelpCircle,
  },
  {
    title: "Find key concepts",
    description: "Discover important ideas and definitions quickly.",
    prompt: "Find the key concepts and important definitions in my uploaded notes.",
    icon: Search,
  },
];

function CitationCard({
  citation,
  highlighted,
}: {
  citation: Citation;
  highlighted: boolean;
}) {
  return (
    <div
      className={`p-3 rounded-xl border transition-colors ${
        highlighted
          ? "border-[#7885ff] bg-[#e5e8ff]/60 dark:bg-[#242841]"
          : "border-[#dce5f6] dark:border-[#2f324a] bg-[#f5f8ff]/80 dark:bg-[#101321]/70"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#202642] dark:text-[#f4f5ff] min-w-0">
          <span className="font-mono text-[#5864ca] dark:text-[#7885ff]">
            [{citation.source_number}]
          </span>
          <span className="truncate">{citation.filename}</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#5e6886] dark:text-[#aeb2c5] shrink-0">
          <span>Page {citation.page_number}</span>
          <span aria-hidden="true">·</span>
          <span>Chunk #{citation.chunk_index + 1}</span>
          <span aria-hidden="true">·</span>
          <span>{(citation.score * 100).toFixed(0)}% match</span>
        </div>
      </div>
      <p className="text-[12px] leading-relaxed text-[#5e6886] dark:text-[#aeb2c5]">
        “{citation.snippet}”
      </p>
    </div>
  );
}

function AssistantMessageBubble({ message }: { message: ChatMessage }) {
  const [sourcesOpen, setSourcesOpen] = useState(message.citations.length > 0);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);

  const renderContentWithCitations = (text: string) => {
    const parts = text.split(/(\[\d+\])/g);
    return parts.map((part, idx) => {
      const match = /^\[(\d+)\]$/.exec(part);
      if (match) {
        const num = Number(match[1]);
        const exists = message.citations.some((c) => c.source_number === num);
        if (exists) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setSourcesOpen(true);
                setActiveCitation(num);
              }}
              className="inline-flex items-center justify-center mx-0.5 px-1.5 py-0.5 rounded bg-[#e5e8ff] dark:bg-[#5b54cf]/30 text-[#283b75] dark:text-[#9c9bff] font-mono text-[11px] font-semibold hover:bg-[#7885ff]/30 transition-colors align-baseline"
              title={`Inspect source [${num}]`}
            >
              [{num}]
            </button>
          );
        }
      }
      return <span key={idx}>{part}</span>;
    });
  };

  return (
    <div className="self-start max-w-[92%] md:max-w-[84%] flex flex-col gap-2">
      <div className="px-4 py-3.5 rounded-2xl rounded-bl-sm bg-white dark:bg-[#1c1f33] border border-[#dce5f6] dark:border-[#2f324a] text-[#202642] dark:text-[#f4f5ff] shadow-sm">
        {!message.grounded && (
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#b45309] dark:text-[#fbbf24] mb-2 pb-2 border-b border-[#dce5f6] dark:border-[#2f324a]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Insufficient evidence in uploaded sources</span>
          </div>
        )}

        <div className="text-[14px] leading-relaxed whitespace-pre-wrap">
          {renderContentWithCitations(message.content)}
        </div>

        {message.citations.length > 0 && (
          <div className="mt-3 pt-3 border-t border-[#dce5f6] dark:border-[#2f324a]">
            <button
              type="button"
              onClick={() => setSourcesOpen((prev) => !prev)}
              className="flex items-center gap-2 text-[12px] font-semibold text-[#5864ca] dark:text-[#7885ff] hover:opacity-85 transition-opacity"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                Sources cited ({message.citations.length})
              </span>
              {sourcesOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {sourcesOpen && (
              <div className="mt-2.5 flex flex-col gap-2">
                {message.citations.map((cit) => (
                  <CitationCard
                    key={`${cit.doc_id}-${cit.chunk_index}-${cit.source_number}`}
                    citation={cit}
                    highlighted={activeCitation === cit.source_number}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatWorkspace({
  messages,
  documents,
  selectedDocId,
  onSelectDocId,
  sending,
  uploading,
  uploadNotice,
  chatError,
  onSendQuestion,
  onUploadFile,
  onOpenDocuments,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const showWelcome = messages.length === 0;

  useEffect(() => {
    if (messages.length > 0) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [messages.length, sending]);

  function resizeTextarea() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    await onSendQuestion(trimmed);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (input.trim() && !sending) {
        void handleSubmit(e as unknown as FormEvent);
      }
    }
  }

  function handleShortcutClick(prompt: string) {
    setInput(prompt);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      resizeTextarea();
    });
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <main className="flex-1 flex flex-col px-4 md:px-8 pt-6 md:pt-8 pb-4 max-w-4xl w-full mx-auto">
        {showWelcome && (
          <>
            {/* Welcome Hero with Orbital Sphere */}
            <section className="flex items-center justify-between gap-6 mb-8">
              <div className="max-w-lg">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-[#5e6886] dark:text-[#7885ff] mb-3">
                  <Sparkles className="w-3.5 h-3.5 text-[#7885ff]" />
                  <span>Your personal study space</span>
                </div>

                <h1 className="font-display text-[32px] md:text-[38px] leading-[1.12] font-bold tracking-tight hero-grad-text text-balance mb-3">
                  Good to see you.
                  <br />
                  What shall we learn?
                </h1>

                <p className="text-[14px] leading-relaxed text-[#5e6886] dark:text-[#aeb2c5] mb-3">
                  Your notes, your knowledge, all in one place. Upload PDFs or lecture notes and ask questions with page-level citations.
                </p>

                <div className="inline-flex items-center gap-2 text-[12px] text-[#5e6886] dark:text-[#aeb2c5]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#7885ff] shrink-0" />
                  <span>
                    {documents.length === 0
                      ? "Upload a PDF or notes file below to ground answers in your sources"
                      : `${documents.length} ${
                          documents.length === 1 ? "source" : "sources"
                        } indexed in FAISS vector database`}
                  </span>
                </div>
              </div>

              {/* Orbital Sphere Graphic (Tablet/Desktop) */}
              <div
                className="hidden sm:block relative w-44 h-40 shrink-0"
                aria-hidden="true"
              >
                <div className="orb-core absolute w-24 h-24 left-10 top-8 rounded-full" />
                <span className="orbit-ring absolute inset-x-1 inset-y-6 -rotate-12" />
                <span className="orbit-ring absolute inset-x-7 inset-y-1 rotate-[58deg]" />
              </div>
            </section>

            {/* Study Shortcuts 2x2 / 4-col Grid */}
            <section
              aria-label="Study shortcuts"
              className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch mb-6"
            >
              {STUDY_SHORTCUTS.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.title}
                    type="button"
                    onClick={() => handleShortcutClick(card.prompt)}
                    className="card-surface group h-full flex flex-col items-start text-left p-4 rounded-2xl border transition-transform duration-150 hover:-translate-y-0.5 hover:border-[#7885ff]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff]"
                  >
                    <div className="w-full flex items-center justify-between mb-3">
                      <Icon className="w-5 h-5 text-[#7885ff]" />
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#65719a] dark:text-[#777d9c] opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <strong className="font-display text-[13px] font-semibold text-[#202642] dark:text-[#f4f5ff] mb-1">
                      {card.title}
                    </strong>
                    <p className="text-[11px] leading-relaxed text-[#5e6886] dark:text-[#aeb2c5]">
                      {card.description}
                    </p>
                  </button>
                );
              })}
            </section>
          </>
        )}

        {/* Chat Area */}
        <section className="flex-1 flex flex-col justify-start min-h-16">
          {showWelcome ? (
            <div className="flex flex-wrap items-center justify-center gap-2 py-4 text-center text-[12px] text-[#5e6886] dark:text-[#aeb2c5]">
              <span>
                Start with a question or choose a study shortcut above.
              </span>
              {documents.length === 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onOpenDocuments}
                    className="font-semibold text-[#5864ca] dark:text-[#7885ff] hover:underline"
                  >
                    Manage documents
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-4 py-2" aria-live="polite">
              {messages.map((msg) =>
                msg.role === "user" ? (
                  <div
                    key={msg.id}
                    className="self-end max-w-[85%] md:max-w-[76%] px-4 py-3 rounded-2xl rounded-br-sm bg-[#5b54cf] text-white text-[14px] leading-relaxed whitespace-pre-wrap shadow-sm"
                  >
                    {msg.content}
                  </div>
                ) : (
                  <AssistantMessageBubble key={msg.id} message={msg} />
                )
              )}

              {sending && (
                <div className="self-start px-4 py-3 rounded-2xl rounded-bl-sm bg-white dark:bg-[#1c1f33] border border-[#dce5f6] dark:border-[#2f324a] flex items-center gap-2.5 text-[13px] text-[#5e6886] dark:text-[#aeb2c5]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#7885ff]" />
                  <span>Searching FAISS passages and drafting grounded answer…</span>
                </div>
              )}

              {chatError && (
                <div
                  role="alert"
                  className="self-start max-w-[85%] px-4 py-3 rounded-xl border border-[#ba1a1a]/30 dark:border-[#ff5449]/35 bg-[#ba1a1a]/10 dark:bg-[#ff5449]/10 text-[#ba1a1a] dark:text-[#ff5449] text-[13px]"
                >
                  {chatError}
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </section>
      </main>

      {/* Sticky Bottom Composer */}
      <section className="sticky bottom-0 z-20 px-4 md:px-8 pt-2 pb-4 max-w-4xl w-full mx-auto bg-gradient-to-t from-[#edf4ff] via-[#edf4ff]/95 to-transparent dark:from-[#0e101a] dark:via-[#0e101a]/95">
        {/* Source Scope & Upload Feedback Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2">
          <div className="flex items-center gap-2 text-[12px]">
            {documents.length > 0 && (
              <label className="flex items-center gap-1.5 text-[#5e6886] dark:text-[#aeb2c5]">
                <span>Source scope:</span>
                <select
                  value={selectedDocId || "all"}
                  onChange={(e) =>
                    onSelectDocId(e.target.value === "all" ? null : e.target.value)
                  }
                  className="rounded-lg border border-[#dce5f6] dark:border-[#2f324a] bg-white/90 dark:bg-[#1c1f33] text-[#202642] dark:text-[#f4f5ff] text-[12px] font-medium px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-[#7885ff]"
                >
                  <option value="all">
                    All documents ({documents.length})
                  </option>
                  {documents.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.filename}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {uploading && (
            <div className="flex items-center gap-1.5 text-[12px] text-[#5864ca] dark:text-[#7885ff]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Extracting text & building FAISS embeddings…</span>
            </div>
          )}

          {!uploading && uploadNotice && (
            <div
              className={`text-[12px] ${
                uploadNotice.type === "error"
                  ? "text-[#ba1a1a] dark:text-[#ff5449]"
                  : "text-[#5864ca] dark:text-[#7885ff]"
              }`}
            >
              {uploadNotice.text}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex items-end gap-2.5 p-2.5 md:p-3 rounded-[18px] border border-[#dce5f6] dark:border-[#7885ff]/25 bg-white dark:bg-[#1c1f33]/95 backdrop-blur-md shadow-xl"
        >
          <input
            ref={fileInputRef}
            id="composerFileInput"
            type="file"
            accept=".pdf,.txt,.md,.docx"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void onUploadFile(f);
              }
              e.target.value = "";
            }}
            className="hidden"
          />

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title="Upload PDF, DOCX, TXT, or Markdown"
            aria-label="Attach and index a document"
            className="w-9 h-9 rounded-lg bg-[#e5efff] dark:bg-[#242841] text-[#5e6886] dark:text-[#aeb2c5] hover:text-[#202642] dark:hover:text-[#f4f5ff] grid place-items-center shrink-0 transition-colors disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              resizeTextarea();
            }}
            onKeyDown={handleKeyDown}
            placeholder="Ask anything about your study materials…"
            aria-label="Write your question"
            className="flex-1 min-w-0 max-h-32 resize-none border-0 bg-transparent px-1 py-1.5 text-[#202642] dark:text-[#f4f5ff] placeholder:text-[#65719a] dark:placeholder:text-[#777d9c] text-[14px] focus:outline-none focus:ring-0"
          />

          <button
            type="submit"
            disabled={!input.trim() || sending}
            aria-label="Send message"
            className="send-grad w-9 h-9 rounded-lg text-white grid place-items-center shrink-0 disabled:opacity-45 transition-opacity"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowUp className="w-4 h-4" />
            )}
          </button>
        </form>

        <p className="text-center text-[11px] text-[#5e6886] dark:text-[#aeb2c5] mt-2">
          RAG Notebook can make mistakes. Verify important details against your cited sources.
        </p>
      </section>
    </div>
  );
}
