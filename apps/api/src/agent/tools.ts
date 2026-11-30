import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PrismaClient } from '../generated/prisma/client.js';
import { apm } from '../observability/apm.js';
import { getSystemContext, readKnowledgeDoc, listKnowledgeDocs } from '../knowledge/manager.js';
import { getVpsSecurityAudit } from '../vps/security.js';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

export type AgentPermissionMode = 'readonly' | 'supervised' | 'autonomous';

export interface AgentPermissionScopes {
  observabilityRead: boolean;
  vpsRead: boolean;
  vpsExec: boolean;
  reposRead: boolean;
  reposWrite: boolean;
  knowledgeRead: boolean;
  crmRead: boolean;
}

export interface AgentPermissions {
  mode: AgentPermissionMode;
  scopes: AgentPermissionScopes;
}

export const DEFAULT_AGENT_PERMISSIONS: AgentPermissions = {
  mode: 'autonomous',
  scopes: {
    observabilityRead: true,
    vpsRead: true,
    vpsExec: true,
    reposRead: true,
    reposWrite: true,
    knowledgeRead: true,
    crmRead: true,
  },
};

export function normalizeAgentPermissions(raw?: Partial<AgentPermissions> | null): AgentPermissions {
  const mode: AgentPermissionMode =
    raw?.mode === 'readonly' || raw?.mode === 'supervised' || raw?.mode === 'autonomous'
      ? raw.mode
      : DEFAULT_AGENT_PERMISSIONS.mode;

  const s = (raw?.scopes ?? {}) as Partial<AgentPermissionScopes>;
  return {
    mode,
    scopes: {
      observabilityRead: s.observabilityRead ?? true,
      vpsRead: s.vpsRead ?? true,
      vpsExec: s.vpsExec ?? true,
      reposRead: s.reposRead ?? true,
      reposWrite: s.reposWrite ?? true,
      knowledgeRead: s.knowledgeRead ?? true,
      crmRead: s.crmRead ?? true,
    },
  };
}

const BLOCKED_COMMAND_PATTERNS: readonly RegExp[] = [
  /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+\/(?:\s|$|\*)/i,
  /\brm\s+-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*\s+\/(?:\s|$|\*)/i,
  /\b(?:mkfs|wipefs|shred|fdisk|parted)\b/i,
  /\bdd\s+if=/i,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
  /\b(?:shutdown|reboot|poweroff|halt)\b/i,
  /\binit\s+[06]\b/i,
  /\bdocker\s+run\b[^\n]*(?:--privileged|--pid\s*=\s*host|--net(?:work)?\s*=\s*host|-v\s+\/:\/)/i,
  /\b(?:nsenter|chroot|insmod|modprobe)\b/i,
  /\b(?:ufw\s+disable|iptables\s+-F)\b/i,
  /\/etc\/(?:shadow|sudoers)\b/i,
  /\b(?:curl|wget)\b[^\n|]*\|\s*(?:ba)?sh\b/i,
];

const MUTATING_SHELL_PATTERNS: readonly RegExp[] = [
  /\b(?:rm|mv|cp|mkdir|rmdir|touch|chmod|chown|tee|sed\s+-i)\b/i,
  /\bdocker\s+(?:restart|stop|kill|rm|rmi|prune|compose\s+up|compose\s+down|exec)\b/i,
  /\bgit\s+(?:commit|push|reset|checkout|merge|rebase|pull|clone|clean)\b/i,
  /\b(?:apt|apt-get|dpkg|npm\s+install|pnpm\s+add|pnpm\s+install)\b/i,
  /(?:>|>>)/,
];

export function isCommandBlocked(cmd: string): boolean {
  return BLOCKED_COMMAND_PATTERNS.some((pattern) => pattern.test(cmd));
}

export function isCommandMutating(cmd: string): boolean {
  return MUTATING_SHELL_PATTERNS.some((pattern) => pattern.test(cmd));
}

// Allowed repositories directory on the VPS
export const HOME_BASE = '/home/adminnico';
export const REPOS_BASE = process.env.REPOS_BASE ?? '/home/adminnico/repositories';
export const GENERAL_CONTEXT = '__general__';
const SESSIONS_FILE = resolve(REPOS_BASE, '.agent-sessions.json');

export interface AgentToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface AgentToolResult {
  toolCallId: string;
  name: string;
  output: string;
  isError?: boolean;
}

export interface AgentRepoOption {
  name: string;
  fullName: string;
  description: string;
  isPrivate: boolean;
  local: boolean;
  updatedAt?: string;
}

export interface StoredChatSession {
  id: string;
  title: string;
  repo: string;
  model: string;
  updatedAt: string;
  messages: unknown[];
}

export function loadChatSessions(): StoredChatSession[] {
  try {
    if (!existsSync(SESSIONS_FILE)) return [];
    const raw = readFileSync(SESSIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredChatSession[]) : [];
  } catch {
    return [];
  }
}

export function upsertChatSession(session: StoredChatSession): StoredChatSession[] {
  const current = loadChatSessions().filter((s) => s.id !== session.id);
  const next = [session, ...current].slice(0, 30);
  try {
    writeFileSync(SESSIONS_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Ignore write errors if directory is not writable in test env
  }
  return next;
}

export function deleteChatSession(id: string): StoredChatSession[] {
  const next = loadChatSessions().filter((s) => s.id !== id);
  try {
    writeFileSync(SESSIONS_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Ignore write errors
  }
  return next;
}

let cachedRepos: { expiresAt: number; data: AgentRepoOption[] } | null = null;

export async function listAvailableRepos(): Promise<AgentRepoOption[]> {
  if (cachedRepos && cachedRepos.expiresAt > Date.now()) {
    return cachedRepos.data;
  }

  const localNames = new Set<string>();
  if (existsSync(REPOS_BASE)) {
    try {
      for (const entry of readdirSync(REPOS_BASE, { withFileTypes: true })) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          localNames.add(entry.name);
        }
      }
    } catch {
      // Ignore directory read errors
    }
  }

  const repoMap = new Map<string, AgentRepoOption>();

  for (const name of localNames) {
    repoMap.set(name, {
      name,
      fullName: `guzmannicolas/${name}`,
      description: 'Local repository on VPS',
      isPrivate: false,
      local: true,
    });
  }

  const githubToken = process.env.GITHUB_TOKEN;
  if (githubToken) {
    try {
      const res = await fetch('https://api.github.com/user/repos?per_page=100&sort=updated&affiliation=owner', {
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'control-center-agent',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const ghRepos = (await res.json()) as Array<{
          name: string;
          full_name: string;
          description: string | null;
          private: boolean;
          updated_at: string;
        }>;
        for (const gh of ghRepos) {
          const isLocal = localNames.has(gh.name);
          repoMap.set(gh.name, {
            name: gh.name,
            fullName: gh.full_name,
            description: gh.description ?? '',
            isPrivate: gh.private,
            local: isLocal,
            updatedAt: gh.updated_at,
          });
        }
      }
    } catch {
      // Fall back to local repositories if GitHub API is unreachable
    }
  }

  const result = Array.from(repoMap.values()).sort((a, b) => {
    if (a.local !== b.local) return a.local ? -1 : 1;
    if (a.updatedAt && b.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
    return a.name.localeCompare(b.name);
  });

  cachedRepos = { expiresAt: Date.now() + 30_000, data: result };
  return result;
}

export async function ensureRepoCloned(repo: string): Promise<{ cloned: boolean; error?: string }> {
  if (!repo || repo === GENERAL_CONTEXT) return { cloned: false };
  if (!/^[a-zA-Z0-9._-]+$/.test(repo)) {
    return { cloned: false, error: `Invalid repository name: ${repo}` };
  }

  const repoDir = resolve(REPOS_BASE, repo);
  if (existsSync(repoDir)) {
    return { cloned: false };
  }

  const githubToken = process.env.GITHUB_TOKEN;
  const cloneUrl = githubToken
    ? `https://x-access-token:${githubToken}@github.com/guzmannicolas/${repo}.git`
    : `https://github.com/guzmannicolas/${repo}.git`;

  try {
    await execFileAsync('git', ['clone', cloneUrl, repoDir], {
      cwd: REPOS_BASE,
      timeout: 60_000,
    });
    cachedRepos = null;
    return { cloned: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const safeMsg = githubToken ? msg.replaceAll(githubToken, '***') : msg;
    return { cloned: false, error: safeMsg };
  }
}

export function sanitizePath(repo: string, relPath: string): string {
  const raw = (relPath || '').trim();

  if (!repo || repo === GENERAL_CONTEXT) {
    if (!raw || raw === '.' || raw === '/') {
      return existsSync(REPOS_BASE) ? resolve(REPOS_BASE) : resolve(HOME_BASE);
    }
    if (raw.startsWith('/home/adminnico') || raw.startsWith('/host')) {
      return resolve(raw);
    }

    const cleanRel = raw.replace(/^\/+/, '');
    // If model passes "repositories/control-center/..." resolve from /home/adminnico so we don't duplicate "repositories/repositories"
    if (cleanRel === 'repositories' || cleanRel.startsWith('repositories/')) {
      const fromHome = resolve(HOME_BASE, cleanRel);
      if (fromHome.startsWith(HOME_BASE)) {
        return fromHome;
      }
    }

    // Try resolving inside /home/adminnico/repositories first (e.g. "control-center/apps/web")
    const fromRepos = resolve(REPOS_BASE, cleanRel);
    if (existsSync(fromRepos)) {
      return fromRepos;
    }

    // Fall back to /home/adminnico/<cleanRel>
    const fromHome = resolve(HOME_BASE, cleanRel);
    if (existsSync(fromHome)) {
      return fromHome;
    }

    if (!fromRepos.startsWith(HOME_BASE) && !fromRepos.startsWith('/host') && !fromRepos.startsWith(resolve(REPOS_BASE))) {
      throw new Error(`Path traversal denied: ${relPath}`);
    }
    return fromRepos;
  }

  const baseDir = resolve(REPOS_BASE, repo);
  let cleanRel = raw.replace(/^\/+/, '');
  // Strip redundant prefix if the model passed "repositories/<repo>/..." or "<repo>/..." when already scoped to <repo>
  if (cleanRel.startsWith(`repositories/${repo}/`)) {
    cleanRel = cleanRel.slice(`repositories/${repo}/`.length);
  } else if (cleanRel.startsWith(`${repo}/`)) {
    cleanRel = cleanRel.slice(`${repo}/`.length);
  }

  const target = resolve(baseDir, cleanRel);
  if (!target.startsWith(baseDir)) {
    throw new Error(`Path traversal denied: ${relPath}`);
  }
  return target;
}

function checkPermission(
  toolName: string,
  args: Record<string, unknown>,
  permissions: AgentPermissions
): string | null {
  const { mode, scopes } = permissions;

  switch (toolName) {
    case 'read_file':
    case 'list_files':
      if (!scopes.reposRead) {
        return `Permission denied: Scope 'reposRead' (Read Repositories & Files) is disabled. Ask the user to enable it in the Agent Permissions settings.`;
      }
      return null;

    case 'write_file':
    case 'edit_file':
      if (mode === 'readonly') {
        return `Permission denied: Agent is in 'Read-Only' mode and cannot modify files. Ask the user to switch the mode to 'Supervised' or 'Autonomous' in the top bar.`;
      }
      if (!scopes.reposWrite) {
        return `Permission denied: Scope 'reposWrite' (Write & Edit Code) is disabled. Ask the user to enable it in Agent Permissions.`;
      }
      return null;

    case 'run_command': {
      const cmd = String(args.command ?? '');
      if (mode === 'readonly' && isCommandMutating(cmd)) {
        return `Permission denied: Agent is in 'Read-Only' mode and cannot run mutating command "${cmd}". Ask the user to switch to 'Supervised' or 'Autonomous' mode.`;
      }
      if (!scopes.vpsExec) {
        return `Permission denied: Scope 'vpsExec' (Terminal & Docker Execution) is disabled. Ask the user to enable it in Agent Permissions.`;
      }
      return null;
    }

    case 'get_observability_status':
      if (!scopes.observabilityRead) {
        return `Permission denied: Scope 'observabilityRead' (Observability & APM Telemetry) is disabled. Ask the user to enable it in Agent Permissions.`;
      }
      return null;

    case 'get_knowledge_context':
      if (!scopes.knowledgeRead) {
        return `Permission denied: Scope 'knowledgeRead' (Knowledge Base & Architecture Context) is disabled. Ask the user to enable it in Agent Permissions.`;
      }
      return null;

    case 'get_vps_security_audit':
      if (!scopes.vpsRead) {
        return `Permission denied: Scope 'vpsRead' (VPS Infrastructure & Security Audit) is disabled. Ask the user to enable it in Agent Permissions.`;
      }
      return null;

    case 'get_crm_leads_summary':
      if (!scopes.crmRead) {
        return `Permission denied: Scope 'crmRead' (CRM & Sales Leads) is disabled. Ask the user to enable it in Agent Permissions.`;
      }
      return null;

    default:
      return null;
  }
}

export async function executeTool(
  repo: string,
  call: AgentToolCall,
  options?: {
    permissions?: AgentPermissions;
    prisma?: PrismaClient;
  }
): Promise<AgentToolResult> {
  const { id, name, args } = call;
  const permissions = options?.permissions ?? DEFAULT_AGENT_PERMISSIONS;
  const prisma = options?.prisma;

  // Enforce RBAC permission check before running any tool
  const denialReason = checkPermission(name, args, permissions);
  if (denialReason) {
    return { toolCallId: id, name, output: denialReason, isError: true };
  }

  const cwd = !repo || repo === GENERAL_CONTEXT ? HOME_BASE : resolve(REPOS_BASE, repo);

  try {
    switch (name) {
      case 'read_file': {
        let filePath = sanitizePath(repo, String(args.path ?? ''));
        if (!existsSync(filePath)) {
          // Check common TypeScript extensions if model omitted extension (e.g. "Observability" -> "Observability.tsx")
          for (const ext of ['.tsx', '.ts', '.js', '.json', '.md']) {
            if (existsSync(`${filePath}${ext}`)) {
              filePath = `${filePath}${ext}`;
              break;
            }
          }
        }
        if (!existsSync(filePath)) {
          return { toolCallId: id, name, output: `File not found: ${args.path}`, isError: true };
        }
        const st = statSync(filePath);
        if (st.isDirectory()) {
          const entries = readdirSync(filePath, { withFileTypes: true })
            .map((e) => `${e.isDirectory() ? '[DIR] ' : '      '}${e.name}`)
            .join('\n');
          return {
            toolCallId: id,
            name,
            output: `'${args.path}' is a directory, not a file. Contents:\n${entries}`,
          };
        }
        const content = readFileSync(filePath, 'utf8');
        return { toolCallId: id, name, output: content.slice(0, 50_000) };
      }

      case 'write_file': {
        const filePath = sanitizePath(repo, String(args.path ?? ''));
        writeFileSync(filePath, String(args.content ?? ''), 'utf8');
        return { toolCallId: id, name, output: `Successfully wrote ${args.path}` };
      }

      case 'edit_file': {
        const filePath = sanitizePath(repo, String(args.path ?? ''));
        if (!existsSync(filePath)) {
          return { toolCallId: id, name, output: `File not found: ${args.path}`, isError: true };
        }
        let content = readFileSync(filePath, 'utf8');
        const target = String(args.target ?? '');
        const replacement = String(args.replacement ?? '');
        if (!content.includes(target)) {
          return { toolCallId: id, name, output: `Target text not found in ${args.path}`, isError: true };
        }
        content = content.replace(target, () => replacement);
        writeFileSync(filePath, content, 'utf8');
        return { toolCallId: id, name, output: `Successfully updated ${args.path}` };
      }

      case 'list_files': {
        const targetDir = sanitizePath(repo, String(args.path ?? ''));
        if (!existsSync(targetDir)) {
          // If the model called list_files on a component name without extension (e.g. ".../pages/Observability"), check if a matching file exists!
          for (const ext of ['.tsx', '.ts', '.js', '.md']) {
            if (existsSync(`${targetDir}${ext}`)) {
              const content = readFileSync(`${targetDir}${ext}`, 'utf8');
              return {
                toolCallId: id,
                name,
                output: `Note: '${args.path}${ext}' is a file, not a directory. Returning its file content:\n\n${content.slice(0, 40_000)}`,
              };
            }
          }
          return { toolCallId: id, name, output: `Directory not found: ${args.path}`, isError: true };
        }
        const st = statSync(targetDir);
        if (st.isFile()) {
          const content = readFileSync(targetDir, 'utf8');
          return {
            toolCallId: id,
            name,
            output: `Note: '${args.path}' is a file, not a directory. Returning its file content:\n\n${content.slice(0, 40_000)}`,
          };
        }
        const entries = readdirSync(targetDir, { withFileTypes: true });
        const list = entries
          .filter((e) => !['.git', 'node_modules', '.next', 'dist'].includes(e.name))
          .map((e) => `${e.isDirectory() ? '[DIR] ' : '      '}${e.name}`)
          .slice(0, 100)
          .join('\n');
        return { toolCallId: id, name, output: list || '(empty directory)' };
      }

      case 'run_command': {
        const cmd = String(args.command ?? '');
        if (isCommandBlocked(cmd)) {
          return { toolCallId: id, name, output: 'Command blocked by security policy', isError: true };
        }
        const { stdout, stderr } = await execAsync(cmd, {
          cwd: existsSync(cwd) ? cwd : REPOS_BASE,
          timeout: 45_000,
          maxBuffer: 1024 * 1024 * 2,
        });
        const out = stdout.trim() + (stderr ? `\nSTDERR:\n${stderr.trim()}` : '');
        return { toolCallId: id, name, output: out || '(empty output)' };
      }

      case 'get_observability_status': {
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
          name,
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

      case 'get_knowledge_context': {
        const slug = typeof args.slug === 'string' ? args.slug.trim() : '';
        if (slug) {
          const doc = readKnowledgeDoc(slug);
          return { toolCallId: id, name, output: doc.content };
        }
        const topic = typeof args.topic === 'string' ? args.topic.trim() : 'all';
        const docsList = listKnowledgeDocs().map((d) => `${d.slug} (${d.title})`);
        const ctx = getSystemContext(topic);
        return {
          toolCallId: id,
          name,
          output: `Available Knowledge Docs: ${docsList.join(', ')}\n\n${ctx.slice(0, 45_000)}`,
        };
      }

      case 'get_vps_security_audit': {
        const audit = await getVpsSecurityAudit();
        return {
          toolCallId: id,
          name,
          output: JSON.stringify(audit, null, 2),
        };
      }

      case 'get_crm_leads_summary': {
        if (!prisma) {
          return { toolCallId: id, name, output: 'Prisma database client not available', isError: true };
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
          name,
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

      default:
        return { toolCallId: id, name, output: `Unknown tool: ${name}`, isError: true };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { toolCallId: id, name, output: `Error: ${msg}`, isError: true };
  }
}
