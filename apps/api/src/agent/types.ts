import type { PrismaClient } from '../generated/prisma/client.js';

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

export interface AgentToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface AgentToolResult {
  toolCallId: string;
  name: string;
  output: string;
  isError?: boolean;
}

export interface AgentStepEvent {
  type: 'thought' | 'tool_call' | 'tool_result' | 'final' | 'error';
  content: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  toolOutput?: string;
}

export interface ChatTurnMessage {
  role: 'user' | 'model';
  text: string;
}

export interface RunAgentOptions {
  repo: string;
  instruction: string;
  apiKey?: string;
  provider?: 'gemini' | 'openrouter';
  modelName?: string;
  priorHistory?: ChatTurnMessage[];
  permissions?: AgentPermissions;
  prisma?: PrismaClient;
}

/** Optional hooks injected by the orchestrator into the provider loops. */
export interface LoopExtras {
  /** Extra metadata merged into every LLM trace (e.g. runId, taskId). */
  traceMeta?: Record<string, unknown>;
  /** Awaited before every model request (used for rate limiting). May throw to abort. */
  beforeRequest?: () => Promise<void>;
}

export interface AgentRepoOption {
  name: string;
  fullName: string;
  description: string;
  isPrivate: boolean;
  local: boolean;
  updatedAt?: string;
}

export interface StoredChatSession {
  id: string;
  title: string;
  repo: string;
  model: string;
  updatedAt: string;
  messages: unknown[];
}

export interface UniversalParamProperty {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description: string;
}

export interface UniversalToolDefinition {
  name: string;
  description: string;
  properties: Record<string, UniversalParamProperty>;
  required?: string[];
}
