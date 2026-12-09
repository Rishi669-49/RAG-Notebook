import type {
  ChatMessage,
  ConversationDetail,
  ConversationSummary,
  DocumentChunk,
  DocumentRecord,
  HealthStatus,
  RagSettings,
} from "./types";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") {
        message = body.detail;
      } else if (typeof body?.error === "string") {
        message = body.error;
      }
    } catch {
      // keep default error message
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchHealth(): Promise<HealthStatus> {
  return requestJson<HealthStatus>("/api/health");
}

export async function fetchDocuments(): Promise<DocumentRecord[]> {
  const data = await requestJson<{ documents: DocumentRecord[] }>("/api/documents");
  return data.documents;
}

export async function uploadDocument(file: File): Promise<{
  document: DocumentRecord;
  preview_chunks: DocumentChunk[];
}> {
  const form = new FormData();
  form.append("file", file);
  return requestJson<{ document: DocumentRecord; preview_chunks: DocumentChunk[] }>(
    "/api/documents/upload",
    {
      method: "POST",
      body: form,
    }
  );
}

export async function fetchDocumentChunks(docId: string): Promise<{
  document: DocumentRecord;
  chunks: DocumentChunk[];
}> {
  return requestJson<{ document: DocumentRecord; chunks: DocumentChunk[] }>(
    `/api/documents/${encodeURIComponent(docId)}/chunks`
  );
}

export async function deleteDocument(docId: string): Promise<void> {
  await requestJson<{ deleted: boolean }>(`/api/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
}

export async function fetchConversations(): Promise<ConversationSummary[]> {
  const data = await requestJson<{ conversations: ConversationSummary[] }>(
    "/api/conversations"
  );
  return data.conversations;
}

export async function fetchConversation(convId: string): Promise<ConversationDetail> {
  return requestJson<ConversationDetail>(
    `/api/conversations/${encodeURIComponent(convId)}`
  );
}

export async function deleteConversation(convId: string): Promise<void> {
  await requestJson<{ deleted: boolean }>(
    `/api/conversations/${encodeURIComponent(convId)}`,
    { method: "DELETE" }
  );
}

export async function clearAllConversations(): Promise<void> {
  await requestJson<{ cleared: boolean }>("/api/conversations", {
    method: "DELETE",
  });
}

export async function fetchSettings(): Promise<RagSettings> {
  return requestJson<RagSettings>("/api/settings");
}

export async function updateSettings(
  patch: Partial<RagSettings>
): Promise<RagSettings> {
  return requestJson<RagSettings>("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export async function sendChatQuestion(params: {
  question: string;
  conversation_id?: string | null;
  document_ids?: string[] | null;
  top_k?: number;
  min_similarity?: number;
  response_style?: string;
}): Promise<{
  conversation_id: string;
  user_message: ChatMessage;
  assistant_message: ChatMessage;
  grounded: boolean;
  insufficient_context_reason?: string | null;
}> {
  return requestJson("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}
