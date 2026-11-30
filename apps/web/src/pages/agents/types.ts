export interface AgentEvent {
  type: 'thought' | 'tool_call' | 'tool_result' | 'final' | 'error';
  content: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  toolOutput?: string;
}

export interface RepoOption {
  name: string;
  fullName: string;
  description: string;
  isPrivate: boolean;
  local: boolean;
  updatedAt?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  contextLabel: string;
  events: AgentEvent[];
  status: 'streaming' | 'done' | 'error';
  createdAt?: string;
  /** Set when the message is driven by a background orchestrator run. */
  runId?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  repo: string;
  provider?: 'gemini' | 'openrouter';
  model: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export type AgentPermissionMode = 'readonly' | 'supervised' | 'autonomous';

export interface AgentPermissionScopes {
  observabilityRead: boolean;
  vpsRead: boolean;
  vpsExec: boolean;
  reposRead: boolean;
  reposWrite: boolean;
  knowledgeRead: boolean;
  crmRead: boolean;
}

export interface AgentPermissions {
  mode: AgentPermissionMode;
  scopes: AgentPermissionScopes;
}

export interface AgentVaultConfig {
  defaultProvider: 'gemini' | 'openrouter';
  geminiConfigured: boolean;
  geminiMasked: string | null;
  openrouterConfigured: boolean;
  openrouterMasked: string | null;
  permissions?: AgentPermissions;
}
