import type { Limits } from './rate-limit.js';

export type Provider = 'gemini' | 'openrouter';

export interface PoolModel {
  provider: Provider;
  model: string;
  limits: Limits;
}

export const DEFAULT_PLANNER = { provider: 'gemini' as Provider, model: 'gemini-2.5-pro' };

/**
 * Free / low-cost worker pool. Free tiers change often: override with the
 * FREE_MODELS_JSON env var (array of PoolModel) instead of editing code.
 * The default limits are conservative estimates, not guarantees.
 */
const DEFAULT_FREE_POOL: PoolModel[] = [
  { provider: 'openrouter', model: 'openrouter/free', limits: { rpm: 20, rpd: 250 } },
  { provider: 'gemini', model: 'gemini-2.5-flash', limits: { rpm: 8, rpd: 200 } },
  { provider: 'gemini', model: 'gemini-2.5-flash-lite', limits: { rpm: 12, rpd: 800 } },
  { provider: 'openrouter', model: 'nvidia/nemotron-3.5-lightning:free', limits: { rpm: 15, rpd: 100 } },
  { provider: 'openrouter', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', limits: { rpm: 15, rpd: 100 } },
  { provider: 'openrouter', model: 'meta-llama/llama-3.3-70b-instruct:free', limits: { rpm: 15, rpd: 50 } },
  { provider: 'openrouter', model: 'qwen/qwen3-coder:free', limits: { rpm: 15, rpd: 50 } },
  { provider: 'openrouter', model: 'mistralai/mistral-small-3.2-24b-instruct:free', limits: { rpm: 15, rpd: 50 } },
];

/** Cheap (paid) worker pool used when "free models" is off. */
const CHEAP_POOL: PoolModel[] = [
  { provider: 'gemini', model: 'gemini-2.5-flash', limits: { rpm: 60, rpd: 100000 } },
  { provider: 'gemini', model: 'gemini-2.5-flash-lite', limits: { rpm: 60, rpd: 100000 } },
];

export function getFreePool(): PoolModel[] {
  const raw = process.env.FREE_MODELS_JSON;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as PoolModel[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through to defaults
    }
  }
  return DEFAULT_FREE_POOL;
}

export function getWorkerPool(useFreeModels: boolean): PoolModel[] {
  return useFreeModels ? getFreePool() : CHEAP_POOL;
}

/** Heavy-model limits used only to keep planner/escalation calls polite. */
export const HEAVY_LIMITS: Limits = { rpm: 20, rpd: 10000 };
