import { GoogleGenAI } from '@google/genai';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { recordLlmTrace } from '../../observability/telemetry.js';
import type { Provider } from './models.js';

export interface CompleteInput {
  provider: Provider;
  model: string;
  apiKey: string;
  system: string;
  prompt: string;
  json?: boolean;
  caller: string;
  runId: string;
  prisma?: PrismaClient;
}

/** Single-shot completion (no tools). Used by the planner and the synthesizer. */
export async function complete(input: CompleteInput): Promise<string> {
  const started = Date.now();
  let text = '';
  let promptTokens = 0;
  let completionTokens = 0;

  try {
    if (input.provider === 'gemini') {
      const ai = new GoogleGenAI({ apiKey: input.apiKey });
      const res = await ai.models.generateContent({
        model: input.model,
        contents: input.prompt,
        config: {
          systemInstruction: input.system,
          temperature: 0.2,
          ...(input.json ? { responseMimeType: 'application/json' } : {}),
        },
      });
      text = res.text ?? '';
      promptTokens = res.usageMetadata?.promptTokenCount ?? 0;
      completionTokens = res.usageMetadata?.candidatesTokenCount ?? 0;
    } else {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://control.nicoguzmandev.com',
          'X-Title': 'Control Center Orchestrator',
        },
        body: JSON.stringify({
          model: input.model,
          temperature: 0.2,
          messages: [
            { role: 'system', content: input.system },
            { role: 'user', content: input.prompt },
          ],
          ...(input.json ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
      if (!res.ok) throw new Error(`OpenRouter error (${res.status}): ${(await res.text()).slice(0, 500)}`);
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      text = data.choices?.[0]?.message?.content ?? '';
      promptTokens = data.usage?.prompt_tokens ?? 0;
      completionTokens = data.usage?.completion_tokens ?? 0;
    }
  } catch (err) {
    if (input.prisma) {
      void recordLlmTrace(input.prisma, {
        provider: input.provider,
        model: input.model,
        caller: input.caller,
        durationMs: Date.now() - started,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
        promptPreview: input.prompt.slice(0, 500),
        metadata: { runId: input.runId },
      });
    }
    throw err;
  }

  if (input.prisma) {
    void recordLlmTrace(input.prisma, {
      provider: input.provider,
      model: input.model,
      caller: input.caller,
      promptTokens,
      completionTokens,
      durationMs: Date.now() - started,
      status: 'ok',
      promptPreview: input.prompt.slice(0, 500),
      responsePreview: text.slice(0, 500),
      metadata: { runId: input.runId },
    });
  }
  return text;
}
