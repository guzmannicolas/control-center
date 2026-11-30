/** Minimal subset of ioredis used here (lets tests inject an in-memory fake). */
export interface CounterStore {
  get(key: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  decr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
}

export interface Limits {
  rpm: number;
  rpd: number;
}

export type Acquire = { ok: true } | { ok: false; reason: 'rpm'; retryMs: number } | { ok: false; reason: 'rpd' };

export class QuotaExhaustedError extends Error {
  constructor(public readonly modelId: string) {
    super(`Daily request quota exhausted for ${modelId}`);
    this.name = 'QuotaExhaustedError';
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const dayStamp = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Fixed-window counters per model: requests per minute and per UTC day. */
export async function tryAcquire(
  store: CounterStore,
  modelId: string,
  limits: Limits,
  now = Date.now(),
): Promise<Acquire> {
  const minuteKey = `cc:rl:${modelId}:m:${Math.floor(now / 60_000)}`;
  const dayKey = `cc:rl:${modelId}:d:${dayStamp(now)}`;

  const usedToday = Number((await store.get(dayKey)) ?? 0);
  if (usedToday >= limits.rpd) return { ok: false, reason: 'rpd' };

  const minuteCount = await store.incr(minuteKey);
  if (minuteCount === 1) await store.expire(minuteKey, 90);
  if (minuteCount > limits.rpm) {
    await store.decr(minuteKey);
    return { ok: false, reason: 'rpm', retryMs: 60_000 - (now % 60_000) + 50 };
  }

  const dayCount = await store.incr(dayKey);
  if (dayCount === 1) await store.expire(dayKey, 26 * 3600);
  return { ok: true };
}

/** True when the model still has requests left today (does not consume quota). */
export async function hasDailyQuota(store: CounterStore, modelId: string, limits: Limits, now = Date.now()) {
  const used = Number((await store.get(`cc:rl:${modelId}:d:${dayStamp(now)}`)) ?? 0);
  return used < limits.rpd;
}

/** Waits for a free slot (up to maxWaitMs); throws QuotaExhaustedError when the daily cap is reached. */
export async function waitForSlot(
  store: CounterStore,
  modelId: string,
  limits: Limits,
  maxWaitMs = 180_000,
): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    const res = await tryAcquire(store, modelId, limits);
    if (res.ok) return;
    if (res.reason === 'rpd') throw new QuotaExhaustedError(modelId);
    if (Date.now() + res.retryMs > deadline) throw new Error(`Rate limit wait exceeded for ${modelId}`);
    await sleep(res.retryMs);
  }
}
