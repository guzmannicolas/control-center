import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AgentPermissions } from '../types.js';
import { buildSystemInstruction } from '../providers/system-instruction.js';
import { runGeminiLoop } from '../providers/gemini.js';
import { runOpenRouterLoop } from '../providers/openrouter.js';
import { getProviderApiKey } from '../permissions-store.js';
import { getWorkerPool, HEAVY_LIMITS, type PoolModel, type Provider } from './models.js';
import { waitForSlot, type CounterStore } from './rate-limit.js';

export class AllModelsUnavailableError extends Error {
  constructor() {
    super('All worker models are out of quota (or have no API key configured)');
    this.name = 'AllModelsUnavailableError';
  }
}

export interface TaskRunContext {
  prisma: PrismaClient;
  store: CounterStore;
  runId: string;
  repo: string;
  useFreeModels: boolean;
  heavy: { provider: Provider; model: string };
  permissions: AgentPermissions;
  onModel: (provider: Provider, model: string) => Promise<void>;
}

export interface TaskInput {
  key: string;
  instruction: string;
  allowWrite: boolean;
}

const WORKER_ADDENDUM = `
YOU ARE A WORKER executing exactly ONE sub-task assigned by an orchestrator. You do not see the wider conversation.
- Do only what the task says. Do not expand the scope.
- Finish with a concise final answer (max ~300 words): concrete facts, paths changed, key command output. No filler.`;

function rotate<T>(items: T[], seed: string): T[] {
  if (items.length === 0) return items;
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const start = h % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

async function runOn(ctx: TaskRunContext, task: TaskInput, model: PoolModel, apiKey: string): Promise<string> {
  await ctx.onModel(model.provider, model.model);
  const isGeneral = !ctx.repo || ctx.repo === '__general__';
  const permissions: AgentPermissions = task.allowWrite ? ctx.permissions : { ...ctx.permissions, mode: 'readonly' };
  const system = buildSystemInstruction(ctx.repo, isGeneral, permissions) + WORKER_ADDENDUM;
  const loop = model.provider === 'openrouter' ? runOpenRouterLoop : runGeminiLoop;

  let final: string | null = null;
  const gen = loop(ctx.repo, task.instruction, apiKey, model.model, [], system, permissions, ctx.prisma, {
    traceMeta: { runId: ctx.runId, taskKey: task.key },
    beforeRequest: () => waitForSlot(ctx.store, `${model.provider}:${model.model}`, model.limits),
  });
  for await (const ev of gen) {
    if (ev.type === 'final') final = ev.content;
    if (ev.type === 'error') throw new Error(ev.content);
  }
  if (final === null) throw new Error('Worker finished without a final answer');
  return final;
}

/**
 * Runs one task on the worker pool. Policy: rotate through the pool, skipping models without
 * quota or key; after two real failures escalate to the heavy model. When nothing is available
 * at all, throws AllModelsUnavailableError so the run can pause instead of failing.
 */
export async function executeTask(ctx: TaskRunContext, task: TaskInput): Promise<string> {
  const candidates = rotate(getWorkerPool(ctx.useFreeModels), task.key);
  let failures = 0;
  let lastError: unknown = null;

  for (const model of candidates) {
    if (failures >= 2) break;
    const apiKey = getProviderApiKey(model.provider);
    if (!apiKey) continue;
    try {
      return await runOn(ctx, task, model, apiKey);
    } catch (err) {
      if (err instanceof Error && err.name === 'QuotaExhaustedError') continue;
      failures++;
      lastError = err;
    }
  }

  if (failures === 0) throw new AllModelsUnavailableError();

  const heavyKey = getProviderApiKey(ctx.heavy.provider);
  if (!heavyKey) throw lastError instanceof Error ? lastError : new Error('Task failed');
  return runOn(ctx, task, { ...ctx.heavy, limits: HEAVY_LIMITS }, heavyKey);
}
