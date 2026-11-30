import type { FastifyPluginAsync } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import type { PrismaClient } from '../generated/prisma/client.js';
import { listAvailableRepos } from '../agent/repos.js';
import { getProviderApiKey } from '../agent/permissions-store.js';
import { DEFAULT_PLANNER } from '../agent/orchestrator/models.js';
import { createOrchestratorQueue, enqueueRun } from '../agent/orchestrator/queue.js';
import { usedTokens } from '../agent/orchestrator/runner.js';
import { GENERAL_CONTEXT } from '../agent/sandbox.js';

const CreateRunSchema = z.object({
  goal: z.string().trim().min(5).max(8000),
  repo: z.string().trim().default(GENERAL_CONTEXT),
  plannerProvider: z.enum(['gemini', 'openrouter']).default(DEFAULT_PLANNER.provider),
  plannerModel: z.string().trim().min(1).max(120).optional(),
  useFreeModels: z.boolean().default(false),
  allowFreeForPrivate: z.boolean().default(false),
  budgetTokens: z.number().int().min(10_000).max(5_000_000).default(300_000),
  budgetMinutes: z.number().int().min(1).max(720).default(30),
});

const IdParams = z.object({ id: z.uuid() });

const naturalKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key, undefined, { numeric: true });

export const agentRunRoutes: FastifyPluginAsync<{ prisma: PrismaClient; redis: Redis }> = async (app, { prisma, redis }) => {
  const queue = createOrchestratorQueue(redis);

  app.post('/agent/runs', async (req, reply) => {
    const parsed = CreateRunSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    const body = parsed.data;
    const plannerModel = body.plannerModel ?? (body.plannerProvider === DEFAULT_PLANNER.provider ? DEFAULT_PLANNER.model : '');
    if (!plannerModel) return reply.code(400).send({ error: 'plannerModel is required for this provider' });
    if (!getProviderApiKey(body.plannerProvider)) {
      return reply.code(400).send({ error: `No API key configured in the Vault for '${body.plannerProvider}'` });
    }

    // Free tiers may log or train on prompts: only public GitHub repos are allowed by default.
    if (body.useFreeModels && !body.allowFreeForPrivate) {
      const repos = body.repo === GENERAL_CONTEXT ? [] : await listAvailableRepos();
      const known = repos.find((r) => r.name === body.repo);
      const isPublic = Boolean(known && known.updatedAt !== undefined && !known.isPrivate);
      if (!isPublic) {
        return reply.code(400).send({
          error:
            'Free models are disabled for the General/VPS context and for private or unverified repos, because free providers may log prompts. Enable "allow free models for private data" to override.',
        });
      }
    }

    const run = await prisma.agentRun.create({
      data: {
        goal: body.goal,
        repo: body.repo,
        plannerProvider: body.plannerProvider,
        plannerModel,
        useFreeModels: body.useFreeModels,
        allowFreeForPrivate: body.allowFreeForPrivate,
        budgetTokens: body.budgetTokens,
        budgetMs: body.budgetMinutes * 60_000,
      },
    });
    await enqueueRun(queue, run.id);
    return reply.code(201).send({ run });
  });

  app.get('/agent/runs', async () => {
    const runs = await prisma.agentRun.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: {
        id: true, goal: true, repo: true, status: true, useFreeModels: true, plannerModel: true,
        createdAt: true, finishedAt: true, error: true,
        tasks: { select: { status: true } },
      },
    });
    return {
      runs: runs.map(({ tasks, ...r }) => ({
        ...r,
        taskCount: tasks.length,
        doneCount: tasks.filter((t) => t.status === 'done').length,
      })),
    };
  });

  app.get('/agent/runs/:id', async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const run = await prisma.agentRun.findUnique({ where: { id }, include: { tasks: true } });
    if (!run) return reply.code(404).send({ error: 'Run not found' });
    return { run: { ...run, tasks: [...run.tasks].sort(naturalKey) }, usedTokens: await usedTokens(prisma, id) };
  });

  app.post('/agent/runs/:id/cancel', async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const res = await prisma.agentRun.updateMany({
      where: { id, status: { notIn: ['done', 'failed', 'cancelled'] } },
      data: { status: 'cancelled', finishedAt: new Date() },
    });
    if (res.count === 0) return reply.code(409).send({ error: 'Run is not active' });
    return { ok: true };
  });

  app.post('/agent/runs/:id/pause', async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const res = await prisma.agentRun.updateMany({
      where: { id, status: { in: ['queued', 'planning', 'running'] } },
      data: { status: 'paused', error: 'Paused by user' },
    });
    if (res.count === 0) return reply.code(409).send({ error: 'Run cannot be paused' });
    return { ok: true };
  });

  app.post('/agent/runs/:id/resume', async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const run = await prisma.agentRun.findUnique({ where: { id } });
    if (!run || !['paused', 'failed'].includes(run.status)) return reply.code(409).send({ error: 'Run cannot be resumed' });

    const used = await usedTokens(prisma, id);
    const budgetTokens = used >= run.budgetTokens ? used + 300_000 : run.budgetTokens;
    if (run.status === 'failed') {
      await prisma.agentTask.updateMany({ where: { runId: id, status: { in: ['failed', 'skipped'] } }, data: { status: 'pending', error: null } });
    }
    await prisma.agentRun.update({ where: { id }, data: { status: 'queued', error: null, finishedAt: null, budgetTokens } });
    await enqueueRun(queue, id);
    return { ok: true };
  });
};
