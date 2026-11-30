import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AgentToolResult } from '../types.js';
import { isCommandBlocked, HOME_BASE, REPOS_BASE, GENERAL_CONTEXT } from '../sandbox.js';

const execAsync = promisify(exec);

export async function executeRunCommand(
  repo: string,
  id: string,
  args: Record<string, unknown>
): Promise<AgentToolResult> {
  const cmd = String(args.command ?? '');
  if (isCommandBlocked(cmd)) {
    return { toolCallId: id, name: 'run_command', output: 'Command blocked by security policy', isError: true };
  }

  const cwd = !repo || repo === GENERAL_CONTEXT ? HOME_BASE : resolve(REPOS_BASE, repo);

  try {
    const { stdout, stderr } = await execAsync(cmd, {
      cwd: existsSync(cwd) ? cwd : REPOS_BASE,
      timeout: 45_000,
      maxBuffer: 1024 * 1024 * 2,
    });
    const out = stdout.trim() + (stderr ? `\nSTDERR:\n${stderr.trim()}` : '');
    return { toolCallId: id, name: 'run_command', output: out || '(empty output)' };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { toolCallId: id, name: 'run_command', output: `Execution error: ${msg}`, isError: true };
  }
}
