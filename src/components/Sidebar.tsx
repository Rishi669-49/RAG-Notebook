import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Home,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import type { ConversationSummary } from "../types";

export type WorkspaceView = "notebook" | "documents";

interface SidebarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  onSelectConversation: (convId: string) => void;
  onDeleteConversation: (convId: string) => void;
  onNewConversation: () => void;
  onClearHistory: () => void;
  onOpenSettings: () => void;
  documentsCount: number;
}

export function Sidebar({
  activeView,
  onSelectView,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  conversations,
  activeConversationId,
  onSelectConversation,
  onDeleteConversation,
  onNewConversation,
  onClearHistory,
  onOpenSettings,
  documentsCount,
}: SidebarProps) {
  const showLabels = !collapsed;

  const sidebarContent = (isMobile: boolean) => {
    const labelVisible = isMobile || showLabels;

    return (
      <div className="flex flex-col h-full px-4 py-6">
        <div className="flex items-center gap-3 pb-6">
          <div className="brand-mark-grad w-10 h-10 rounded-[14px] grid place-items-center font-display text-lg font-bold text-white shrink-0">
            R
          </div>
          {labelVisible && (
            <div className="flex flex-col min-w-0">
              <strong className="font-display text-[15px] font-semibold text-[#202642] dark:text-[#f4f5ff] truncate">
                RAG Notebook
              </strong>
              <span className="text-[11px] font-medium text-[#5e6886] dark:text-[#aeb2c5] truncate">
                Student Edition
              </span>
            </div>
          )}
          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation drawer"
              className="ml-auto w-9 h-9 rounded-lg grid place-items-center text-[#5e6886] dark:text-[#aeb2c5] hover:bg-[#e5efff] dark:hover:bg-[#242841] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff]"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="ml-auto w-8 h-8 rounded-lg grid place-items-center text-[#5e6886] dark:text-[#aeb2c5] hover:bg-[#e5efff] dark:hover:bg-[#242841] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff]"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onNewConversation();
            if (isMobile) onCloseMobile();
          }}
          className="new-chat-grad w-full h-11 px-3 rounded-[14px] border flex items-center justify-center md:justify-start gap-2.5 text-[#202642] dark:text-[#f4f5ff] font-semibold text-[13px] mb-6 transition-colors hover:border-[#7885ff]/60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff]"
        >
          <Plus className="w-4 h-4 text-[#7885ff] shrink-0" />
          {labelVisible && <span className="truncate">New conversation</span>}
        </button>

        {labelVisible && (
          <div className="text-[11px] font-semibold text-[#65719a] dark:text-[#777d9c] px-2 pb-2">
            Workspace
          </div>
        )}

        <nav className="flex flex-col gap-1 mb-6">
          <button
            type="button"
            onClick={() => {
              onSelectView("notebook");
              if (isMobile) onCloseMobile();
            }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium text-left transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff] ${
              activeView === "notebook"
                ? "bg-[#e5e8ff] dark:bg-[#5b54cf]/20 text-[#283b75] dark:text-[#f4f5ff]"
                : "text-[#5e6886] dark:text-[#aeb2c5] hover:bg-[#e5efff] dark:hover:bg-[#242841]"
            }`}
          >
            <Home
              className={`w-4 h-4 shrink-0 ${
                activeView === "notebook" ? "text-[#7885ff]" : ""
              }`}
            />
            {labelVisible && <span className="truncate">My notebook</span>}
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectView("documents");
              if (isMobile) onCloseMobile();
            }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium text-left transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff] ${
              activeView === "documents"
                ? "bg-[#e5e8ff] dark:bg-[#5b54cf]/20 text-[#283b75] dark:text-[#f4f5ff]"
                : "text-[#5e6886] dark:text-[#aeb2c5] hover:bg-[#e5efff] dark:hover:bg-[#242841]"
            }`}
          >
            <FileText
              className={`w-4 h-4 shrink-0 ${
                activeView === "documents" ? "text-[#7885ff]" : ""
              }`}
            />
            {labelVisible && (
              <span className="flex-1 flex items-center justify-between gap-2 truncate">
                <span className="truncate">My documents</span>
                <span className="font-mono tabular-nums text-[11px] text-[#65719a] dark:text-[#777d9c]">
                  {documentsCount}
                </span>
              </span>
            )}
          </button>
        </nav>

        {labelVisible && (
          <>
            <div className="flex items-center justify-between px-2 pb-2">
              <span className="text-[11px] font-semibold text-[#65719a] dark:text-[#777d9c]">
                Recent
              </span>
              {conversations.length > 0 && (
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="text-[11px] font-medium text-[#65719a] dark:text-[#777d9c] hover:text-[#202642] dark:hover:text-[#f4f5ff] transition-colors"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex-1 flex flex-col gap-1 overflow-y-auto min-h-0 pr-0.5">
              {conversations.length === 0 ? (
                <div className="px-3 py-2 text-[12px] text-[#65719a] dark:text-[#777d9c]">
                  No recent conversations
                </div>
              ) : (
                conversations.map((conv) => {
                  const isActive =
                    activeView === "notebook" &&
                    activeConversationId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-1 rounded-lg transition-colors ${
                        isActive
                          ? "bg-[#e5e8ff]/80 dark:bg-[#242841]"
                          : "hover:bg-[#e5efff] dark:hover:bg-[#242841]/70"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectConversation(conv.id);
                          if (isMobile) onCloseMobile();
                        }}
                        className={`flex-1 min-w-0 text-left px-3 py-2 text-[13px] truncate ${
                          isActive
                            ? "text-[#283b75] dark:text-[#f4f5ff] font-medium"
                            : "text-[#5e6886] dark:text-[#aeb2c5]"
                        }`}
                        title={conv.title}
                      >
                        {conv.title}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteConversation(conv.id);
                        }}
                        aria-label={`Delete ${conv.title}`}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 mr-1 rounded text-[#65719a] dark:text-[#777d9c] hover:text-[#ba1a1a] dark:hover:text-[#ff5449] transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        <div className="mt-auto pt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              if (isMobile) onCloseMobile();
            }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[#5e6886] dark:text-[#aeb2c5] hover:bg-[#e5efff] dark:hover:bg-[#242841] text-[13px] font-medium text-left transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7885ff]"
          >
            <Settings className="w-4 h-4 shrink-0" />
            {labelVisible && <span className="truncate">Settings</span>}
          </button>

          <div className="w-full flex items-center gap-3 pt-3 px-1 border-t border-[#dce5f6] dark:border-[#2f324a]">
            <span className="avatar-grad w-9 h-9 rounded-full grid place-items-center font-display text-[13px] font-semibold text-white shrink-0">
              S
            </span>
            {labelVisible && (
              <div className="flex flex-col min-w-0">
                <strong className="text-[13px] font-semibold text-[#202642] dark:text-[#f4f5ff] truncate">
                  Student account
                </strong>
                <small className="text-[11px] text-[#5e6886] dark:text-[#aeb2c5] truncate">
                  Local study vault
                </small>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop / Tablet Persistent Sidebar */}
      <aside
        aria-label="Main navigation"
        className={`hidden md:flex flex-col shrink-0 min-h-screen sticky top-0 h-screen bg-[#f5f8ff]/85 dark:bg-[#101321]/85 border-r border-[#dce5f6] dark:border-[#2f324a] backdrop-blur-xl transition-all duration-200 ${
          collapsed ? "w-20" : "w-64"
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Drawer Scrim & Panel */}
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-[#0e101a]/70 backdrop-blur-sm z-30 md:hidden"
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Mobile navigation drawer"
        className={`fixed inset-y-0 left-0 w-72 max-w-[84vw] bg-[#f5f8ff]/95 dark:bg-[#101321]/95 border-r border-[#dce5f6] dark:border-[#2f324a] backdrop-blur-xl z-40 md:hidden transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {sidebarContent(true)}
      </aside>
    </>
  );
}
