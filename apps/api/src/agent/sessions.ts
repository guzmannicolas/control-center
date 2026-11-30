import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StoredChatSession } from './types.js';
import { REPOS_BASE } from './sandbox.js';

const SESSIONS_FILE = resolve(REPOS_BASE, '.agent-sessions.json');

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
    // Ignore write errors if directory is not writable in test or mock env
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
