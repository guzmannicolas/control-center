import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentRepoOption } from './types.js';
import { REPOS_BASE, GENERAL_CONTEXT } from './sandbox.js';

const execFileAsync = promisify(execFile);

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
