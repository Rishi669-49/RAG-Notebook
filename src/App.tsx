import { useCallback, useEffect, useState } from "react";
import { Menu, Moon, Sun } from "lucide-react";
import {
  clearAllConversations,
  deleteConversation,
  deleteDocument,
  fetchConversation,
  fetchConversations,
  fetchDocuments,
  fetchSettings,
  sendChatQuestion,
  updateSettings,
  uploadDocument,
} from "./api";
import { ChatWorkspace } from "./components/ChatWorkspace";
import { DocumentsView } from "./components/DocumentsView";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar, type WorkspaceView } from "./components/Sidebar";
import type {
  ChatMessage,
  ConversationSummary,
  DocumentRecord,
  RagSettings,
} from "./types";

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeView, setActiveView] = useState<WorkspaceView>("notebook");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [settings, setSettings] = useState<RagSettings>({
    top_k: 5,
    min_similarity: 0.35,
    response_style: "balanced",
  });

  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle("dark", darkMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", darkMode ? "#101321" : "#edf4ff");
    }
  }, [darkMode]);

  const refreshAll = useCallback(async () => {
    try {
      const [docs, convs, cfg] = await Promise.all([
        fetchDocuments(),
        fetchConversations(),
        fetchSettings(),
      ]);
      setDocuments(docs);
      setConversations(convs);
      setSettings(cfg);
    } catch (err) {
      console.error("Failed initial sync:", err);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  async function handleUploadFile(file: File) {
    setUploading(true);
    setUploadNotice(null);
    setDocumentsError(null);
    try {
      const res = await uploadDocument(file);
      const doc = res.document;
      setDocuments((prev) => [doc, ...prev]);
      setUploadNotice({
        type: "success",
        text: `Indexed ${doc.filename} · ${doc.page_count} ${
          doc.page_count === 1 ? "page" : "pages"
        } · ${doc.chunk_count} chunks`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to upload document.";
      setUploadNotice({ type: "error", text: msg });
      setDocumentsError(msg);
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteDocument(docId: string) {
    setDocumentsError(null);
    try {
      await deleteDocument(docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      if (selectedDocId === docId) {
        setSelectedDocId(null);
      }
    } catch (err) {
      setDocumentsError(
        err instanceof Error ? err.message : "Failed to delete document."
      );
    }
  }

  async function handleSelectConversation(convId: string) {
    setActiveView("notebook");
    setChatError(null);
    try {
      const detail = await fetchConversation(convId);
      setActiveConversationId(detail.id);
      setMessages(detail.messages);
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : "Failed to load conversation."
      );
    }
  }

  async function handleDeleteConversation(convId: string) {
    try {
      await deleteConversation(convId);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConversationId === convId) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      console.error("Delete conversation failed:", err);
    }
  }

  async function handleClearHistory() {
    try {
      await clearAllConversations();
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
    } catch (err) {
      console.error("Clear history failed:", err);
    }
  }

  function handleNewConversation() {
    setActiveView("notebook");
    setActiveConversationId(null);
    setMessages([]);
    setChatError(null);
  }

  async function handleSendQuestion(question: string) {
    setSending(true);
    setChatError(null);

    const optimisticUser: ChatMessage = {
      id: `temp-${Date.now()}`,
      conversation_id: activeConversationId || "pending",
      role: "user",
      content: question,
      citations: [],
      grounded: true,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await sendChatQuestion({
        question,
        conversation_id: activeConversationId,
        document_ids: selectedDocId ? [selectedDocId] : null,
        top_k: settings.top_k,
        min_similarity: settings.min_similarity,
        response_style: settings.response_style,
      });

      setActiveConversationId(res.conversation_id);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        res.user_message,
        res.assistant_message,
      ]);

      const convs = await fetchConversations();
      setConversations(convs);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to get answer from RAG backend.";
      setChatError(msg);
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
    } finally {
      setSending(false);
    }
  }

  async function handleSaveSettings(patch: Partial<RagSettings>) {
    const updated = await updateSettings(patch);
    setSettings(updated);
  }

  return (
    <div className="relative min-h-screen bg-[#edf4ff] dark:bg-[#0e101a] text-[#202642] dark:text-[#f4f5ff]">
      {/* Ambient Starfield Background */}
      <div
        className="ambient-bg fixed inset-0 pointer-events-none overflow-hidden z-0"
        aria-hidden="true"
      >
        <i className="star-dot" style={{ left: "21%", top: "17%" }} />
        <i className="star-dot" style={{ left: "78%", top: "22%" }} />
        <i className="star-dot" style={{ left: "64%", top: "53%" }} />
        <i className="star-dot" style={{ left: "88%", top: "76%" }} />
        <i className="star-dot" style={{ left: "37%", top: "82%" }} />
        <i className="star-dot" style={{ left: "52%", top: "13%" }} />
        <i className="star-dot" style={{ left: "12%", top: "65%" }} />
        <i className="star-dot" style={{ left: "91%", top: "40%" }} />
      </div>

      {/* App Shell */}
      <div className="relative z-10 min-h-screen flex">
        <Sidebar
          activeView={activeView}
          onSelectView={setActiveView}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          conversations={conversations}
          activeConversationId={activeConversationId}
          onSelectConversation={(id) => void handleSelectConversation(id)}
          onDeleteConversation={(id) => void handleDeleteConversation(id)}
          onNewConversation={handleNewConversation}
          onClearHistory={() => void handleClearHistory()}
          onOpenSettings={() => setSettingsOpen(true)}
          documentsCount={documents.length}
        />

        <div className="flex-1 min-w-0 min-h-screen flex flex-col">
          {/* Topbar */}
          <header className="sticky top-0 z-20 h-16 md:h-20 px-4 md:px-8 flex items-center justify-between gap-4 border-b border-[#dce5f6]/70 dark:border-[#2f324a]/60 bg-[#edf4ff]/80 dark:bg-[#0e101a]/80 backdrop-blur-md">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-[14px] border border-[#dce5f6] dark:border-[#2f324a] bg-white dark:bg-[#1c1f33] text-[#202642] dark:text-[#f4f5ff] shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="md:hidden font-display text-[15px] font-semibold text-[#202642] dark:text-[#f4f5ff] whitespace-nowrap">
                RAG Notebook
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="hidden sm:inline text-[12px] font-medium text-[#5e6886] dark:text-[#aeb2c5] whitespace-nowrap">
                Student Edition
              </span>
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label={darkMode ? "Switch to light theme" : "Switch to dark theme"}
                title={darkMode ? "Switch to light theme" : "Switch to dark theme"}
                className="inline-flex items-center justify-center w-10 h-10 rounded-[14px] border border-[#dce5f6] dark:border-[#2f324a] bg-white dark:bg-[#1c1f33] text-[#202642] dark:text-[#f4f5ff] hover:border-[#7885ff]/50 transition-colors shrink-0"
              >
                {darkMode ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
              <span className="avatar-grad w-9 h-9 rounded-full grid place-items-center font-display text-[13px] font-semibold text-white shrink-0">
                S
              </span>
            </div>
          </header>

          {activeView === "notebook" ? (
            <ChatWorkspace
              messages={messages}
              documents={documents}
              selectedDocId={selectedDocId}
              onSelectDocId={setSelectedDocId}
              sending={sending}
              uploading={uploading}
              uploadNotice={uploadNotice}
              chatError={chatError}
              onSendQuestion={handleSendQuestion}
              onUploadFile={handleUploadFile}
              onOpenDocuments={() => setActiveView("documents")}
            />
          ) : (
            <DocumentsView
              documents={documents}
              uploading={uploading}
              uploadError={documentsError}
              onUploadFile={handleUploadFile}
              onDeleteDocument={handleDeleteDocument}
              onAskAboutDocument={(doc) => {
                setSelectedDocId(doc.id);
                setActiveView("notebook");
              }}
            />
          )}
        </div>
      </div>

      <SettingsModal
        key={`${settings.top_k}-${settings.min_similarity}-${settings.response_style}-${settingsOpen}`}
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
}
