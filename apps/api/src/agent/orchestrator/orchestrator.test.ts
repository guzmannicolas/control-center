import { describe, expect, it } from 'vitest';
import { extractJson, validatePlan } from './plan.js';
import { tryAcquire, waitForSlot, QuotaExhaustedError, type CounterStore } from './rate-limit.js';

const task = (id: string, dependsOn: string[] = []) => ({ id, title: id, instruction: `do ${id}`, dependsOn });

describe('validatePlan', () => {
  it('accepts a valid DAG and applies defaults', () => {
    const plan = validatePlan({ tasks: [task('t1'), task('t2', ['t1'])] });
    expect(plan.tasks[1]!.allowWrite).toBe(false);
    expect(plan.tasks[1]!.files).toEqual([]);
  });

  it('rejects unknown dependencies, duplicates and cycles', () => {
    expect(() => validatePlan({ tasks: [task('t1', ['nope'])] })).toThrow(/unknown task/);
    expect(() => validatePlan({ tasks: [task('t1'), task('t1')] })).toThrow(/Duplicate/);
    expect(() => validatePlan({ tasks: [task('a', ['b']), task('b', ['a'])] })).toThrow(/cycle/);
  });

  it('rejects empty and oversized plans', () => {
    expect(() => validatePlan({ tasks: [] })).toThrow();
    const many = Array.from({ length: 21 }, (_, i) => task(`t${i}`));
    expect(() => validatePlan({ tasks: many })).toThrow();
  });
});

describe('extractJson', () => {
  it('finds JSON wrapped in prose or fences', () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('throws when there is no object', () => {
    expect(() => extractJson('nothing')).toThrow();
  });
});

function fakeStore(): CounterStore {
  const m = new Map<string, number>();
  return {
    get: async (k) => (m.has(k) ? String(m.get(k)) : null),
    incr: async (k) => { m.set(k, (m.get(k) ?? 0) + 1); return m.get(k)!; },
    decr: async (k) => { m.set(k, (m.get(k) ?? 0) - 1); return m.get(k)!; },
    expire: async () => 1,
  };
}

describe('rate limiter', () => {
  const now = Date.UTC(2026, 10, 30, 12, 0, 10);

  it('blocks above the per-minute limit and reports when to retry', async () => {
    const store = fakeStore();
    const limits = { rpm: 2, rpd: 100 };
    expect((await tryAcquire(store, 'm', limits, now)).ok).toBe(true);
    expect((await tryAcquire(store, 'm', limits, now)).ok).toBe(true);
    const third = await tryAcquire(store, 'm', limits, now);
    expect(third).toMatchObject({ ok: false, reason: 'rpm' });
    expect((third as { retryMs: number }).retryMs).toBeGreaterThan(0);
  });

  it('does not charge rejected requests against the daily quota', async () => {
    const store = fakeStore();
    const limits = { rpm: 1, rpd: 2 };
    await tryAcquire(store, 'm', limits, now);
    await tryAcquire(store, 'm', limits, now); // rejected by rpm
    const nextMinute = now + 60_000;
    expect((await tryAcquire(store, 'm', limits, nextMinute)).ok).toBe(true);
    expect(await tryAcquire(store, 'm', limits, nextMinute + 60_000)).toMatchObject({ ok: false, reason: 'rpd' });
  });

  it('waitForSlot throws QuotaExhaustedError when the daily cap is hit', async () => {
    const store = fakeStore();
    await waitForSlot(store, 'x', { rpm: 10, rpd: 1 });
    await expect(waitForSlot(store, 'x', { rpm: 10, rpd: 1 })).rejects.toBeInstanceOf(QuotaExhaustedError);
  });
});
