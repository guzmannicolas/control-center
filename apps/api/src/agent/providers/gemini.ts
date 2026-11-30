import { GoogleGenAI, type Content } from '@google/genai';
import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AgentStepEvent, ChatTurnMessage, AgentPermissions, AgentToolCall, LoopExtras } from '../types.js';
import { toGeminiTools } from '../schema.js';
import { executeTool } from '../executors/index.js';
import { recordLlmTrace } from '../../observability/telemetry.js';

const FALLBACK_MODEL_POOL = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-1.5-flash',
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function* runGeminiLoop(
  repo: string,
  instruction: string,
  apiKey: string,
  modelName: string,
  priorHistory: ChatTurnMessage[],
  systemInstruction: string,
  permissions: AgentPermissions,
  prisma?: PrismaClient,
  extras?: LoopExtras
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

  const geminiTools = toGeminiTools();
  let turns = 0;
  const MAX_TURNS = 25;

  while (turns < MAX_TURNS) {
    turns++;
    let response = null;
    let lastError = '';

    for (let attempt = 0; attempt < modelPool.length + 2; attempt++) {
      const currentModel = modelPool[activeModelIdx % modelPool.length]!;
      await extras?.beforeRequest?.();
      const startTime = Date.now();
      try {
        response = await ai.models.generateContent({
          model: currentModel,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: geminiTools }],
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
            metadata: { repo, turn: turns, ...extras?.traceMeta },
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
            metadata: { repo, turn: turns, attempt, ...extras?.traceMeta },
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
