import { GoogleGenAI, type Content, type FunctionDeclaration, Type } from '@google/genai';
import {
  executeTool,
  ensureRepoCloned,
  GENERAL_CONTEXT,
  DEFAULT_AGENT_PERMISSIONS,
  type AgentToolCall,
  type AgentPermissions,
} from './tools.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { recordLlmTrace } from '../observability/telemetry.js';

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

const FALLBACK_MODEL_POOL = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-1.5-flash',
];

export const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'read_file',
    description:
      'Read the text content of a file. In General context, paths can start with "control-center/..." or "repositories/control-center/...".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Relative or absolute path to the file' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create a new file or completely overwrite an existing file.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Relative path to the file' },
        content: { type: Type.STRING, description: 'Content to write' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description: 'Replace an exact target snippet in a file with a replacement snippet.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Relative path to the file' },
        target: { type: Type.STRING, description: 'Exact string to be replaced' },
        replacement: { type: Type.STRING, description: 'Replacement string' },
      },
      required: ['path', 'target', 'replacement'],
    },
  },
  {
    name: 'list_files',
    description: 'List files and directories in a path (use empty string for repositories root).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Relative path to directory (empty for root)' },
      },
    },
  },
  {
    name: 'run_command',
    description: 'Run a shell command on the VPS (e.g. git status, free -h, df -h, docker ps, docker logs).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: { type: Type.STRING, description: 'Shell command string to execute' },
      },
      required: ['command'],
    },
  },
  {
    name: 'get_observability_status',
    description:
      'Query live Control Center Observability service: APM HTTP metrics (latency p50/p95/p99, status codes, slow routes), LLM telemetry (token consumption, USD cost by model, error rate), and recent LLM traces.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'get_knowledge_context',
    description:
      'Read Control Center Knowledge Base architecture docs, database schema, deployment playbooks, or agent skills.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        slug: {
          type: Type.STRING,
          description: 'Optional document slug (e.g. "architecture", "database-schema", "functions"). Omit to get overview.',
        },
        topic: {
          type: Type.STRING,
          description: 'Optional topic filter ("all", "architecture", "skills").',
        },
      },
    },
  },
  {
    name: 'get_vps_security_audit',
    description:
      'Run a live VPS Security Hardening Audit checking SSH config, UFW firewall, Fail2ban, Docker privileges, and OS updates.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'get_crm_leads_summary',
    description:
      'Query live B2B Sales & Leads statistics from PostgreSQL (counts by status, leads without websites, recent leads).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];

const OPENROUTER_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read the text content of a file. In General context, paths can start with "control-center/..." or "repositories/control-center/...".',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative or absolute path to the file' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create a new file or completely overwrite an existing file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path to the file' },
          content: { type: 'string', description: 'Content to write' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace an exact target snippet in a file with a replacement snippet.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path to the file' },
          target: { type: 'string', description: 'Exact string to be replaced' },
          replacement: { type: 'string', description: 'Replacement string' },
        },
        required: ['path', 'target', 'replacement'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and directories in a path (use empty string for repositories root).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path to directory (empty for root)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run a shell command on the VPS (e.g. git status, free -h, df -h, docker ps, docker logs).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command string to execute' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_observability_status',
      description:
        'Query live Control Center Observability service: APM HTTP metrics (latency p50/p95/p99, status codes, slow routes), LLM telemetry (token consumption, USD cost by model, error rate), and recent LLM traces.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_knowledge_context',
      description:
        'Read Control Center Knowledge Base architecture docs, database schema, deployment playbooks, or agent skills.',
      parameters: {
        type: 'object',
        properties: {
          slug: {
            type: 'string',
            description: 'Optional document slug (e.g. "architecture", "database-schema", "functions").',
          },
          topic: {
            type: 'string',
            description: 'Optional topic filter ("all", "architecture", "skills").',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_vps_security_audit',
      description:
        'Run a live VPS Security Hardening Audit checking SSH config, UFW firewall, Fail2ban, Docker privileges, and OS updates.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_crm_leads_summary',
      description:
        'Query live B2B Sales & Leads statistics from PostgreSQL (counts by status, leads without websites, recent leads).',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildSystemInstruction(
  repo: string,
  isGeneral: boolean,
  permissions: AgentPermissions
): string {
  const activeScopes = Object.entries(permissions.scopes)
    .filter(([, enabled]) => enabled)
    .map(([k]) => k)
    .join(', ');
  const disabledScopes = Object.entries(permissions.scopes)
    .filter(([, enabled]) => !enabled)
    .map(([k]) => k)
    .join(', ');

  const permSummary = `ACTIVE PERMISSION MODE: ${permissions.mode.toUpperCase()}
Enabled Scopes: ${activeScopes || 'none'}
Disabled Scopes: ${disabledScopes || 'none'}`;

  const nativeServicesDoc = `NATIVE CONTROL CENTER SERVICE TOOLS:
- When the user asks about the **Observability** service (APM metrics, latency, LLM token usage, costs, or traces), call \`get_observability_status\` and/or read \`control-center/apps/web/src/pages/Observability.tsx\` and \`control-center/apps/api/src/routes/observability.ts\`.
- When the user asks about **Architecture, Database Schema, or Knowledge Base**, call \`get_knowledge_context\`.
- When the user asks about **VPS Security**, call \`get_vps_security_audit\`.
- When the user asks about **Leads or Sales CRM**, call \`get_crm_leads_summary\`.`;

  return isGeneral
    ? `You are an autonomous senior DevOps and full-stack developer agent running inside Nicolas Guzman's Control Center on his Linux VPS (Contabo).
${permSummary}

ENVIRONMENT & PATHS:
1. All git repositories live in '/home/adminnico/repositories' (for example: 'control-center', 'minijuegos', 'nikipepperstattoo', 'resume.nicoguzmandev', 'susterart').
2. For \`read_file\` and \`list_files\`, you can pass paths relative to '/home/adminnico/repositories' (e.g. 'control-center/apps/web/src/pages/Observability.tsx') OR absolute paths starting with '/home/adminnico/...'.
3. You have Docker CLI access via '/var/run/docker.sock' (\`docker ps\`, \`docker logs\`, \`docker system df\`) and VPS host root mounted at '/host'.
${nativeServicesDoc}
Respond in the same language as the user (Spanish by default). Be concise, accurate, and structured.`
    : `You are an autonomous senior developer agent operating inside the repository '${repo}' (/home/adminnico/repositories/${repo}) on Nicolas Guzman's Linux VPS.
${permSummary}
${nativeServicesDoc}
Always inspect existing code before modifying it. Respond in the same language as the user (Spanish by default).`;
}

// OpenRouter Runner
async function* runOpenRouterLoop(
  repo: string,
  instruction: string,
  apiKey: string,
  modelName: string,
  priorHistory: ChatTurnMessage[],
  systemInstruction: string,
  permissions: AgentPermissions,
  prisma?: PrismaClient
): AsyncGenerator<AgentStepEvent> {
  const chosenModel = modelName && modelName !== 'auto' ? modelName : 'meta-llama/llama-3.3-70b-instruct';

  interface OpenRouterMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string | null;
    tool_calls?: Array<{
      id: string;
      type: 'function';
      function: { name: string; arguments: string };
    }>;
    tool_call_id?: string;
  }

  const messages: OpenRouterMessage[] = [
    { role: 'system', content: systemInstruction },
  ];

  for (const h of priorHistory.slice(-12)) {
    if (h.text?.trim()) {
      messages.push({
        role: h.role === 'model' ? 'assistant' : 'user',
        content: h.text,
      });
    }
  }

  messages.push({
    role: 'user',
    content: instruction,
  });

  let turns = 0;
  const MAX_TURNS = 25;

  while (turns < MAX_TURNS) {
    turns++;
    let responseData: any = null;
    const startTime = Date.now();

    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://control.nicoguzmandev.com',
          'X-Title': 'Control Center Agent',
        },
        body: JSON.stringify({
          model: chosenModel,
          messages,
          tools: OPENROUTER_TOOLS,
          temperature: 0.2,
        }),
      });

      const durationMs = Date.now() - startTime;

      if (!res.ok) {
        const errorText = await res.text();
        if (prisma) {
          void recordLlmTrace(prisma, {
            provider: 'openrouter',
            model: chosenModel,
            caller: 'agent',
            durationMs,
            status: 'error',
            errorMessage: errorText.slice(0, 500),
            promptPreview: instruction.slice(0, 500),
            metadata: { repo, turn: turns },
          });
        }
        yield { type: 'error', content: `OpenRouter error (${res.status}): ${errorText}` };
        return;
      }

      responseData = await res.json();

      if (prisma) {
        const usage = responseData?.usage;
        const textPreview = responseData?.choices?.[0]?.message?.content;
        void recordLlmTrace(prisma, {
          provider: 'openrouter',
          model: chosenModel,
          caller: 'agent',
          promptTokens: usage?.prompt_tokens ?? 0,
          completionTokens: usage?.completion_tokens ?? 0,
          durationMs,
          status: 'ok',
          promptPreview: instruction.slice(0, 500),
          responsePreview: typeof textPreview === 'string' ? textPreview.slice(0, 500) : null,
          metadata: { repo, turn: turns },
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      yield { type: 'error', content: `OpenRouter network error: ${msg}` };
      return;
    }

    const choice = responseData?.choices?.[0];
    const assistantMsg = choice?.message;

    if (!assistantMsg) {
      yield { type: 'error', content: 'Empty response from OpenRouter' };
      return;
    }

    messages.push(assistantMsg);

    const textContent = assistantMsg.content;
    const toolCalls = assistantMsg.tool_calls;

    if (!toolCalls || toolCalls.length === 0) {
      yield { type: 'final', content: typeof textContent === 'string' ? textContent : 'Task completed.' };
      return;
    }

    if (textContent && typeof textContent === 'string') {
      yield { type: 'thought', content: textContent };
    }

    for (const call of toolCalls) {
      const callName = call.function.name;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(call.function.arguments || '{}');
      } catch {
        parsedArgs = {};
      }

      const toolCall: AgentToolCall = {
        id: call.id,
        name: callName,
        args: parsedArgs,
      };

      yield {
        type: 'tool_call',
        content: `Executing ${callName}`,
        toolName: callName,
        toolArgs: toolCall.args,
      };

      const result = await executeTool(repo, toolCall, { permissions, prisma });

      yield {
        type: 'tool_result',
        content: `Result of ${callName}`,
        toolName: callName,
        toolOutput: result.output,
      };

      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: result.output,
      });
    }
  }

  yield { type: 'error', content: 'The agent reached the maximum step limit per turn (25).' };
}

// Gemini Runner
async function* runGeminiLoop(
  repo: string,
  instruction: string,
  apiKey: string,
  modelName: string,
  priorHistory: ChatTurnMessage[],
  systemInstruction: string,
  permissions: AgentPermissions,
  prisma?: PrismaClient
): AsyncGenerator<AgentStepEvent> {
  const ai = new GoogleGenAI({ apiKey });

  const preferred = modelName === 'auto' || !modelName ? 'gemini-2.5-flash' : modelName;
  const modelPool = [preferred, ...FALLBACK_MODEL_POOL.filter((m) => m !== preferred)];
  let activeModelIdx = 0;

  const contents: Content[] = [];
  for (const h of priorHistory.slice(-12)) {
    if (h.text?.trim()) {
      contents.push({
        role: h.role === 'model' ? 'model' : 'user',
        parts: [{ text: h.text }],
      });
    }
  }

  contents.push({
    role: 'user',
    parts: [{ text: instruction }],
  });

  let turns = 0;
  const MAX_TURNS = 25;

  while (turns < MAX_TURNS) {
    turns++;
    let response = null;
    let lastError = '';

    for (let attempt = 0; attempt < modelPool.length + 2; attempt++) {
      const currentModel = modelPool[activeModelIdx % modelPool.length]!;
      const startTime = Date.now();
      try {
        response = await ai.models.generateContent({
          model: currentModel,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }],
            temperature: 0.2,
          },
        });
        const durationMs = Date.now() - startTime;
        if (prisma) {
          void recordLlmTrace(prisma, {
            provider: 'gemini',
            model: currentModel,
            caller: 'agent',
            promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
            completionTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
            durationMs,
            status: 'ok',
            promptPreview: instruction.slice(0, 500),
            responsePreview: response.text ? response.text.slice(0, 500) : null,
            metadata: { repo, turn: turns },
          });
        }
        break;
      } catch (err: unknown) {
        const durationMs = Date.now() - startTime;
        const msg = err instanceof Error ? err.message : String(err);
        lastError = msg;
        const isQuotaOrOverload =
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('quota');

        if (prisma) {
          void recordLlmTrace(prisma, {
            provider: 'gemini',
            model: currentModel,
            caller: 'agent',
            durationMs,
            status: isQuotaOrOverload ? 'fallback' : 'error',
            errorMessage: msg,
            promptPreview: instruction.slice(0, 500),
            metadata: { repo, turn: turns, attempt },
          });
        }

        if (isQuotaOrOverload) {
          activeModelIdx++;
          const nextModel = modelPool[activeModelIdx % modelPool.length]!;
          if (attempt >= modelPool.length - 1) {
            yield {
              type: 'thought',
              content: `[Rate Limit] Request quota reached; waiting 10s and rotating to ${nextModel}...`,
            };
            await sleep(10_000);
          }
          continue;
        }
        yield { type: 'error', content: `Model error (${currentModel}): ${msg}` };
        return;
      }
    }

    if (!response) {
      yield { type: 'error', content: `Model error after retries: ${lastError}` };
      return;
    }

    const candidateContent = response.candidates?.[0]?.content;
    if (candidateContent) {
      contents.push(candidateContent);
    }

    const text = response.text;
    const functionCalls = response.functionCalls;

    if (!functionCalls || functionCalls.length === 0) {
      yield { type: 'final', content: text ?? 'Task completed.' };
      return;
    }

    if (text) {
      yield { type: 'thought', content: text };
    }

    const responseParts = [];
    for (const call of functionCalls) {
      const callName = call.name ?? 'unknown_tool';
      const toolCall: AgentToolCall = {
        id: call.id ?? callName,
        name: callName,
        args: (call.args as Record<string, unknown>) ?? {},
      };

      yield {
        type: 'tool_call',
        content: `Executing ${callName}`,
        toolName: callName,
        toolArgs: toolCall.args,
      };

      const result = await executeTool(repo, toolCall, { permissions, prisma });

      yield {
        type: 'tool_result',
        content: `Result of ${callName}`,
        toolName: callName,
        toolOutput: result.output,
      };

      responseParts.push({
        functionResponse: {
          name: callName,
          response: { output: result.output },
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  yield { type: 'error', content: 'The agent reached the maximum step limit per turn (25).' };
}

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
