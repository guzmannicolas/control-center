import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

export const HOME_BASE = '/home/adminnico';
export const REPOS_BASE = process.env.REPOS_BASE ?? '/home/adminnico/repositories';
export const GENERAL_CONTEXT = '__general__';

export const BLOCKED_COMMAND_PATTERNS: readonly RegExp[] = [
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

export const MUTATING_SHELL_PATTERNS: readonly RegExp[] = [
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
