import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AgentStepEvent, ChatTurnMessage, AgentPermissions, AgentToolCall, LoopExtras } from '../types.js';
import { toOpenRouterTools } from '../schema.js';
import { executeTool } from '../executors/index.js';
import { recordLlmTrace } from '../../observability/telemetry.js';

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

export async function* runOpenRouterLoop(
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
  const chosenModel = modelName && modelName !== 'auto' ? modelName : 'meta-llama/llama-3.3-70b-instruct';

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

  const openrouterTools = toOpenRouterTools();
  let turns = 0;
  const MAX_TURNS = 25;

  while (turns < MAX_TURNS) {
    turns++;
    let responseData: any = null;
    await extras?.beforeRequest?.();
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
          tools: openrouterTools,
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
            metadata: { repo, turn: turns, ...extras?.traceMeta },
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
          metadata: { repo, turn: turns, ...extras?.traceMeta },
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
