// Types mirrored from backend schemas (backend/src/schemas/)

export interface UserRead {
  id: string
  name: string | null
  email: string
  is_admin: boolean
  is_active: boolean
  created_at: string
}

export interface UserCreate {
  name: string
  email: string
  password: string
}

export interface UserUpdate {
  name?: string
  email?: string
}

/** A shutdown announced by the provider, for models it serves itself. */
export interface ModelRetirement {
  /** YYYY-MM-DD */
  date: string
  replacement: string
  source: string
  shut_down: boolean
}

export interface RetiringModelUsage {
  model_id: string
  assistants: number
  retirement: ModelRetirement
}

export interface ModelRead {
  id: string
  display_name: string
  model_id: string
  provider: string
  description: string | null
  base_url: string | null
  /** Tokens. null: the window the server knows for the model, or its default. */
  context_window?: number | null
  is_active: boolean
  is_default: boolean
  created_at: string
  updated_at: string
  retirement?: ModelRetirement | null
}

export interface ModelCreate {
  display_name: string
  model_id: string
  provider: string
  description?: string
  base_url?: string
  context_window?: number | null
  is_active?: boolean
  is_default?: boolean
}

export interface ModelUpdate {
  display_name?: string
  description?: string
  base_url?: string
  context_window?: number | null
  is_active?: boolean
  is_default?: boolean
}

export interface AccessTokenResponse {
  access_token: string
  token_type: string
  expires_in: number  // seconds until the access_token expires
}

export interface AssistantRead {
  assistant_id: string
  name: string
  description: string | null
  graph_id: string
  config: Record<string, unknown>
  context: Record<string, unknown>
  metadata: Record<string, unknown>
  version: number
  created_at: string
  updated_at: string
}

export interface AssistantCreate {
  name: string
  description?: string
  graph_id?: string
  config?: Record<string, unknown>
  context?: Record<string, unknown>
  metadata?: Record<string, unknown>
}

export interface AssistantUpdate {
  name?: string
  description?: string
  graph_id?: string
  config?: Record<string, unknown>
  context?: Record<string, unknown>
  metadata?: Record<string, unknown>
}

export interface ThreadRead {
  thread_id: string
  status: "idle" | "busy" | "interrupted" | "error"
  metadata: {
    // assistant_id is reserved by Aegra (tracks last-used assistant after runs).
    // thread_assistant_id is our custom key set at creation time.
    assistant_id?: string | null
    thread_assistant_id?: string
    thread_name?: string
    thread_model?: string
    thread_model_base_url?: string | null
    owner?: string
    [key: string]: unknown
  }
  created_at: string
  updated_at: string
}

export interface ThreadCreate {
  assistant_id: string
  thread_name?: string
  thread_model?: string
  thread_model_base_url?: string | null
}

export interface ApiError {
  detail: string | { msg: string; type: string }[]
}

export type OnboardingStatus = "pending" | "in_progress" | "skipped" | "done"
export type OnboardingStep = "account" | "providers" | "models" | "assistant" | "summary"

export interface SetupStatus {
  needs_admin: boolean
  onboarding_status: OnboardingStatus
  onboarding_step: OnboardingStep
  has_models: boolean
}

export interface CatalogEntryIn {
  model_id: string
  display_name: string
  provider: string
  description?: string | null
}

export interface CatalogEntry extends CatalogEntryIn {
  is_default: boolean
  already_added: boolean
}

export type ProviderName = "anthropic" | "openai" | "openrouter" | "ollama" | "fake"

export interface ProviderStatus {
  provider: ProviderName
  source: "env" | "db" | "none"
  masked: string | null
  base_url: string | null
  status: "ok" | "undecryptable" | "missing"
  editable: boolean
}

export interface ProviderTestResult {
  ok: boolean
  error: string | null
}
