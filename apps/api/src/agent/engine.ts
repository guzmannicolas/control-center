import type { AgentStepEvent, RunAgentOptions } from './types.js';
import { GENERAL_CONTEXT } from './sandbox.js';
import { ensureRepoCloned } from './repos.js';
import { DEFAULT_AGENT_PERMISSIONS } from './permissions.js';
import { buildSystemInstruction } from './providers/system-instruction.js';
import { runGeminiLoop } from './providers/gemini.js';
import { runOpenRouterLoop } from './providers/openrouter.js';
import { toGeminiTools, toOpenRouterTools } from './schema.js';

export type {
  AgentStepEvent,
  ChatTurnMessage,
  RunAgentOptions,
  AgentToolCall,
  AgentToolResult,
  AgentRepoOption,
  StoredChatSession,
  AgentPermissionMode,
  AgentPermissionScopes,
  AgentPermissions,
} from './types.js';

export const AGENT_TOOL_DECLARATIONS = toGeminiTools();
export const OPENROUTER_TOOLS = toOpenRouterTools();

export async function* runAgentLoop(options: RunAgentOptions): AsyncGenerator<AgentStepEvent> {
  const {
    repo,
    instruction,
    apiKey,
    provider = 'gemini',
    modelName = 'auto',
    priorHistory = [],
    permissions = DEFAULT_AGENT_PERMISSIONS,
    prisma,
  } = options;

  const isGeneral = !repo || repo === GENERAL_CONTEXT;

  if (!isGeneral) {
    const cloneStatus = await ensureRepoCloned(repo);
    if (cloneStatus.error) {
      yield { type: 'error', content: `Failed to clone ${repo} from GitHub: ${cloneStatus.error}` };
      return;
    }
    if (cloneStatus.cloned) {
      yield { type: 'thought', content: `[Git] Repository 'guzmannicolas/${repo}' cloned from GitHub to VPS.` };
    }
  }

  const systemInstruction = buildSystemInstruction(repo, isGeneral, permissions);

  if (!apiKey) {
    yield { type: 'error', content: `Missing API Key for provider '${provider}'.` };
    return;
  }

  if (provider === 'openrouter') {
    yield* runOpenRouterLoop(
      repo,
      instruction,
      apiKey,
      modelName,
      priorHistory,
      systemInstruction,
      permissions,
      prisma
    );
  } else {
    yield* runGeminiLoop(
      repo,
      instruction,
      apiKey,
      modelName,
      priorHistory,
      systemInstruction,
      permissions,
      prisma
    );
  }
}
