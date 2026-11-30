import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { processRun, type RunnerDeps } from './runner.js';

export const ORCHESTRATOR_QUEUE = 'agent-orchestrator';

export function createOrchestratorQueue(connection: Redis) {
  return new Queue<{ runId: string }>(ORCHESTRATOR_QUEUE, { connection });
}

/** Enqueues (or re-enqueues after pause/resume) the job that drives a run. */
export async function enqueueRun(queue: Queue<{ runId: string }>, runId: string) {
  await queue.add('run', { runId }, { jobId: `${runId}-${Date.now()}`, removeOnComplete: 200, removeOnFail: 200, attempts: 1 });
}

/**
 * The worker runs inside the API process on purpose: tools need the repos mount, the Docker socket
 * and the Vault, which this container already has. A run can last hours; the lock is renewed
 * automatically and a crashed job is picked up again from PostgreSQL state.
 */
export function startOrchestratorWorker(deps: Omit<RunnerDeps, 'store'> & { prisma: PrismaClient }, connection: Redis, store: RunnerDeps['store']) {
  const worker = new Worker<{ runId: string }>(
    ORCHESTRATOR_QUEUE,
    async (job) => processRun({ ...deps, store }, job.data.runId),
    { connection, concurrency: 2, lockDuration: 120_000 },
  );
  worker.on('failed', (job, err) => deps.log.error({ jobId: job?.id, err: err.message }, 'orchestrator job failed'));
  return worker;
}
