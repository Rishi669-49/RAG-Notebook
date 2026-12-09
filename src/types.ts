export interface DocumentRecord {
  id: string;
  filename: string;
  file_type: string;
  file_size: number;
  page_count: number;
  chunk_count: number;
  char_count: number;
  created_at: string;
}

export interface DocumentChunk {
  faiss_id: number;
  doc_id: string;
  filename: string;
  chunk_index: number;
  page_number: number;
  text: string;
  char_count: number;
  token_estimate: number;
}

export interface Citation {
  source_number: number;
  doc_id: string;
  filename: string;
  page_number: number;
  chunk_index: number;
  score: number;
  snippet: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  grounded: boolean;
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface ConversationDetail {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: ChatMessage[];
}

export type ResponseStyle = "concise" | "balanced" | "detailed" | "quiz";

export interface RagSettings {
  top_k: number;
  min_similarity: number;
  response_style: ResponseStyle;
}

export interface HealthStatus {
  status: string;
  documents_count: number;
  chunks_count: number;
  faiss_vectors: number;
  embedding_dim: number;
}
