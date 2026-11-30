import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AgentToolResult } from '../types.js';
import { apm } from '../../observability/apm.js';
import { getSystemContext, readKnowledgeDoc, listKnowledgeDocs } from '../../knowledge/manager.js';
import { getVpsSecurityAudit } from '../../vps/security.js';

export async function executeObservabilityStatus(id: string, prisma?: PrismaClient): Promise<AgentToolResult> {
  const apiMetrics = apm.getMetrics();
  let llmSummary: Record<string, unknown> = { note: 'Database not attached' };
  let recentTraces: unknown[] = [];

  if (prisma) {
    const [totalCalls, aggregates, byModelRaw, recentRaw, errorCalls] = await Promise.all([
      prisma.llmTrace.count(),
      prisma.llmTrace.aggregate({
        _sum: { totalTokens: true, costUsd: true, durationMs: true },
      }),
      prisma.llmTrace.groupBy({
        by: ['model'],
        _count: { id: true },
        _sum: { totalTokens: true, costUsd: true },
      }),
      prisma.llmTrace.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.llmTrace.count({ where: { status: 'error' } }),
    ]);

    const sumTokens = aggregates._sum.totalTokens ?? 0;
    const sumCost = aggregates._sum.costUsd ?? 0;
    const sumDuration = aggregates._sum.durationMs ?? 0;

    llmSummary = {
      totalCalls,
      totalTokens: sumTokens,
      totalCostUsd: Math.round(sumCost * 10_000) / 10_000,
      avgDurationMs: totalCalls > 0 ? Math.round(sumDuration / totalCalls) : 0,
      errorRatePercent: totalCalls > 0 ? Math.round((errorCalls / totalCalls) * 1000) / 10 : 0,
      byModel: byModelRaw.map((b) => ({
        model: b.model,
        calls: b._count.id,
        tokens: b._sum.totalTokens ?? 0,
        costUsd: Math.round((b._sum.costUsd ?? 0) * 10_000) / 10_000,
      })),
    };

    recentTraces = recentRaw.map((t) => ({
      id: t.id,
      provider: t.provider,
      model: t.model,
      caller: t.caller,
      totalTokens: t.totalTokens,
      costUsd: t.costUsd,
      durationMs: t.durationMs,
      status: t.status,
      errorMessage: t.errorMessage,
      promptPreview: t.promptPreview?.slice(0, 120),
      createdAt: t.createdAt.toISOString(),
    }));
  }

  return {
    toolCallId: id,
    name: 'get_observability_status',
    output: JSON.stringify(
      {
        service: 'Control Center Observability & APM',
        sourceFiles: [
          'apps/web/src/pages/Observability.tsx',
          'apps/api/src/routes/observability.ts',
          'apps/api/src/observability/apm.ts',
          'apps/api/src/observability/telemetry.ts',
          'apps/api/src/observability/queues.ts',
        ],
        apiMetrics,
        llmSummary,
        recentTraces,
      },
      null,
      2
    ),
  };
}

export function executeKnowledgeContext(id: string, args: Record<string, unknown>): AgentToolResult {
  const slug = typeof args.slug === 'string' ? args.slug.trim() : '';
  if (slug) {
    const doc = readKnowledgeDoc(slug);
    return { toolCallId: id, name: 'get_knowledge_context', output: doc.content };
  }
  const topic = typeof args.topic === 'string' ? args.topic.trim() : 'all';
  const docsList = listKnowledgeDocs().map((d) => `${d.slug} (${d.title})`);
  const ctx = getSystemContext(topic);
  return {
    toolCallId: id,
    name: 'get_knowledge_context',
    output: `Available Knowledge Docs: ${docsList.join(', ')}\n\n${ctx.slice(0, 45_000)}`,
  };
}

export async function executeVpsSecurityAudit(id: string): Promise<AgentToolResult> {
  const audit = await getVpsSecurityAudit();
  return {
    toolCallId: id,
    name: 'get_vps_security_audit',
    output: JSON.stringify(audit, null, 2),
  };
}

export async function executeCrmLeadsSummary(id: string, prisma?: PrismaClient): Promise<AgentToolResult> {
  if (!prisma) {
    return { toolCallId: id, name: 'get_crm_leads_summary', output: 'Prisma database client not available', isError: true };
  }
  const [total, byStatus, withoutWeb, recent] = await Promise.all([
    prisma.lead.count(),
    prisma.lead.groupBy({ by: ['status'], _count: { id: true } }),
    prisma.lead.count({ where: { hasWebsite: false } }),
    prisma.lead.findMany({
      take: 10,
      orderBy: { createdAt: 'desc' },
      select: {
        name: true,
        category: true,
        city: true,
        phoneFormatted: true,
        hasWebsite: true,
        status: true,
        rating: true,
      },
    }),
  ]);
  return {
    toolCallId: id,
    name: 'get_crm_leads_summary',
    output: JSON.stringify(
      {
        totalLeads: total,
        withoutWebsite: withoutWeb,
        byStatus: byStatus.map((s) => ({ status: s.status, count: s._count.id })),
        recentLeads: recent,
      },
      null,
      2
    ),
  };
}
