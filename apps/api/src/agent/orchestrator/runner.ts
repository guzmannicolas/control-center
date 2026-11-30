import type { PrismaClient } from '../../generated/prisma/client.js';
import { loadStoredPermissions, getProviderApiKey } from '../permissions-store.js';
import type { Provider } from './models.js';
import { planRun, synthesizeRun } from './planner.js';
import type { CounterStore } from './rate-limit.js';
import { AllModelsUnavailableError, executeTask } from './task-runner.js';

export interface RunnerDeps {
  prisma: PrismaClient;
  store: CounterStore;
  log: { info: (o: unknown, m?: string) => void; error: (o: unknown, m?: string) => void };
}

const CONCURRENCY = 3;
const TERMINAL = ['done', 'failed', 'cancelled'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const activeRuns = new Set<string>();

async function setStatus(prisma: PrismaClient, runId: string, status: string, extra: Record<string, unknown> = {}) {
  // Never overwrite a user cancellation.
  await prisma.agentRun.updateMany({ where: { id: runId, status: { not: 'cancelled' } }, data: { status, ...extra } });
}

export async function usedTokens(prisma: PrismaClient, runId: string): Promise<number> {
  const agg = await prisma.llmTrace.aggregate({
    where: { metadata: { path: ['runId'], equals: runId } },
    _sum: { totalTokens: true },
  });
  return agg._sum.totalTokens ?? 0;
}

/**
 * Drives one run to completion: plan -> execute the task graph -> synthesize.
 * All state lives in PostgreSQL, so after a restart the job simply resumes where it stopped.
 */
export async function processRun(deps: RunnerDeps, runId: string): Promise<void> {
  const { prisma, store, log } = deps;

  // A quick pause+resume can enqueue a second job while the first is still winding down.
  for (let i = 0; i < 60 && activeRuns.has(runId); i++) await sleep(2000);
  activeRuns.add(runId);
  try {
    await drive(deps, runId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error({ runId, err: msg }, 'orchestrator run crashed');
    await setStatus(prisma, runId, 'failed', { error: msg, finishedAt: new Date() });
  } finally {
    activeRuns.delete(runId);
  }
}

async function drive({ prisma, store, log }: RunnerDeps, runId: string): Promise<void> {
  const run = await prisma.agentRun.findUnique({ where: { id: runId } });
  if (!run || TERMINAL.includes(run.status)) return;

  const sessionStart = Date.now();
  const heavy = { provider: run.plannerProvider as Provider, model: run.plannerModel };
  const permissions = loadStoredPermissions();

  // Tasks interrupted by a restart go back to the queue.
  await prisma.agentTask.updateMany({ where: { runId, status: 'running' }, data: { status: 'pending' } });

  const existing = await prisma.agentTask.count({ where: { runId } });
  if (existing === 0) {
    await setStatus(prisma, runId, 'planning', { error: null });
    const apiKey = getProviderApiKey(heavy.provider);
    if (!apiKey) throw new Error(`No API key configured in the Vault for planner provider '${heavy.provider}'`);
    const plan = await planRun({ ...heavy, apiKey, runId, prisma }, run.goal, run.repo);
    await prisma.agentTask.createMany({
      data: plan.tasks.map((t) => ({
        runId,
        key: t.id,
        title: t.title,
        instruction: t.instruction,
        dependsOn: t.dependsOn,
        files: t.files,
        allowWrite: t.allowWrite,
      })),
    });
    await prisma.agentRun.update({ where: { id: runId }, data: { summary: plan.summary } });
    log.info({ runId, tasks: plan.tasks.length }, 'plan created');
  }

  await setStatus(prisma, runId, 'running', { error: null });

  const active = new Map<string, Promise<void>>();
  const filesInUse = new Map<string, string[]>();
  const state: { stopReason: string | null } = { stopReason: null };

  const launch = (task: { key: string; instruction: string; allowWrite: boolean; files: string[] }, deps: string) => {
    filesInUse.set(task.key, task.files);
    const p = (async () => {
      await prisma.agentTask.update({
        where: { runId_key: { runId, key: task.key } },
        data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 }, error: null },
      });
      try {
        const result = await executeTask(
          {
            prisma,
            store,
            runId,
            repo: run.repo,
            useFreeModels: run.useFreeModels,
            heavy,
            permissions,
            onModel: async (provider, model) => {
              await prisma.agentTask.update({ where: { runId_key: { runId, key: task.key } }, data: { provider, model } });
            },
          },
          { key: task.key, allowWrite: task.allowWrite, instruction: deps ? `${task.instruction}\n\n${deps}` : task.instruction },
        );
        await prisma.agentTask.update({
          where: { runId_key: { runId, key: task.key } },
          data: { status: 'done', result: result.slice(0, 20000), finishedAt: new Date() },
        });
      } catch (err) {
        if (err instanceof AllModelsUnavailableError) {
          await prisma.agentTask.update({ where: { runId_key: { runId, key: task.key } }, data: { status: 'pending' } });
          state.stopReason = 'Worker model quota exhausted. Resume later (daily limits reset at 00:00 UTC) or disable free models.';
        } else {
          const msg = err instanceof Error ? err.message : String(err);
          await prisma.agentTask.update({
            where: { runId_key: { runId, key: task.key } },
            data: { status: 'failed', error: msg.slice(0, 2000), finishedAt: new Date() },
          });
        }
      } finally {
        filesInUse.delete(task.key);
        active.delete(task.key);
      }
    })();
    active.set(task.key, p);
  };

  for (;;) {
    const fresh = await prisma.agentRun.findUnique({ where: { id: runId }, select: { status: true, budgetTokens: true, budgetMs: true } });
    if (!fresh || fresh.status === 'cancelled' || fresh.status === 'paused') state.stopReason ??= `stopped:${fresh?.status}`;

    if (!state.stopReason) {
      if (Date.now() - sessionStart > fresh!.budgetMs) {
        state.stopReason = 'Time budget exceeded. Resume to continue.';
      } else if ((await usedTokens(prisma, runId)) > fresh!.budgetTokens) {
        state.stopReason = 'Token budget exceeded. Resume to continue with a larger budget.';
      }
    }

    if (state.stopReason) {
      await Promise.allSettled([...active.values()]);
      if (!state.stopReason.startsWith('stopped:')) {
        await setStatus(prisma, runId, 'paused', { error: state.stopReason });
      }
      return;
    }

    const tasks = await prisma.agentTask.findMany({ where: { runId } });
    const byKey = new Map(tasks.map((t) => [t.key, t]));

    // Tasks whose dependencies failed can never run.
    for (const t of tasks) {
      if (t.status !== 'pending') continue;
      const blocked = t.dependsOn.some((d) => ['failed', 'skipped'].includes(byKey.get(d)?.status ?? ''));
      if (blocked) await prisma.agentTask.update({ where: { id: t.id }, data: { status: 'skipped', error: 'A dependency failed', finishedAt: new Date() } });
    }

    const ready = tasks.filter((t) => t.status === 'pending' && !active.has(t.key) && t.dependsOn.every((d) => byKey.get(d)?.status === 'done'));
    for (const t of ready) {
      if (active.size >= CONCURRENCY) break;
      const busy = new Set([...filesInUse.values()].flat());
      if (t.files.some((f) => busy.has(f))) continue; // never edit the same file in parallel
      const depText = t.dependsOn
        .map((d) => `RESULT OF ${d} (${byKey.get(d)?.title}):\n${(byKey.get(d)?.result ?? '').slice(0, 4000)}`)
        .join('\n\n');
      launch(t, depText);
    }

    const stillPending = tasks.some((t) => ['pending', 'running'].includes(t.status));
    if (active.size === 0 && !ready.length && !stillPending) break;
    if (active.size === 0 && ready.length === 0 && stillPending) {
      // Nothing can start and nothing is running: dependency deadlock guard.
      await prisma.agentTask.updateMany({ where: { runId, status: 'pending' }, data: { status: 'skipped', error: 'Unreachable task' } });
      continue;
    }
    await Promise.race([...active.values(), sleep(1500)]);
  }

  // Synthesis
  await setStatus(prisma, runId, 'synthesizing');
  const finalTasks = await prisma.agentTask.findMany({ where: { runId }, orderBy: { key: 'asc' } });
  if (finalTasks.every((t) => t.status !== 'done')) {
    await setStatus(prisma, runId, 'failed', { error: 'No task completed successfully', finishedAt: new Date() });
    return;
  }
  const apiKey = getProviderApiKey(heavy.provider);
  let result: string;
  try {
    if (!apiKey) throw new Error('missing key');
    result = await synthesizeRun({ ...heavy, apiKey, runId, prisma }, run.goal, finalTasks);
  } catch {
    result = finalTasks.map((t) => `## ${t.title} [${t.status}]\n${t.result ?? t.error ?? ''}`).join('\n\n');
  }
  await setStatus(prisma, runId, 'done', { result, error: null, finishedAt: new Date() });
  log.info({ runId }, 'run finished');
}
