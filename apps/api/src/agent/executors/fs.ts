import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import type { AgentToolResult } from '../types.js';
import { sanitizePath } from '../sandbox.js';

export function executeReadFile(repo: string, id: string, args: Record<string, unknown>): AgentToolResult {
  let filePath = sanitizePath(repo, String(args.path ?? ''));
  if (!existsSync(filePath)) {
    for (const ext of ['.tsx', '.ts', '.js', '.json', '.md']) {
      if (existsSync(`${filePath}${ext}`)) {
        filePath = `${filePath}${ext}`;
        break;
      }
    }
  }

  if (!existsSync(filePath)) {
    return { toolCallId: id, name: 'read_file', output: `File not found: ${args.path}`, isError: true };
  }

  const st = statSync(filePath);
  if (st.isDirectory()) {
    const entries = readdirSync(filePath, { withFileTypes: true })
      .map((e) => `${e.isDirectory() ? '[DIR] ' : '      '}${e.name}`)
      .join('\n');
    return {
      toolCallId: id,
      name: 'read_file',
      output: `'${args.path}' is a directory, not a file. Contents:\n${entries}`,
    };
  }

  const content = readFileSync(filePath, 'utf8');
  return { toolCallId: id, name: 'read_file', output: content.slice(0, 50_000) };
}

export function executeWriteFile(repo: string, id: string, args: Record<string, unknown>): AgentToolResult {
  const filePath = sanitizePath(repo, String(args.path ?? ''));
  writeFileSync(filePath, String(args.content ?? ''), 'utf8');
  return { toolCallId: id, name: 'write_file', output: `Successfully wrote ${args.path}` };
}

export function executeEditFile(repo: string, id: string, args: Record<string, unknown>): AgentToolResult {
  const filePath = sanitizePath(repo, String(args.path ?? ''));
  if (!existsSync(filePath)) {
    return { toolCallId: id, name: 'edit_file', output: `File not found: ${args.path}`, isError: true };
  }

  let content = readFileSync(filePath, 'utf8');
  const target = String(args.target ?? '');
  const replacement = String(args.replacement ?? '');
  if (!content.includes(target)) {
    return { toolCallId: id, name: 'edit_file', output: `Target text not found in ${args.path}`, isError: true };
  }

  content = content.replace(target, () => replacement);
  writeFileSync(filePath, content, 'utf8');
  return { toolCallId: id, name: 'edit_file', output: `Successfully updated ${args.path}` };
}

export function executeListFiles(repo: string, id: string, args: Record<string, unknown>): AgentToolResult {
  const targetDir = sanitizePath(repo, String(args.path ?? ''));
  if (!existsSync(targetDir)) {
    for (const ext of ['.tsx', '.ts', '.js', '.md']) {
      if (existsSync(`${targetDir}${ext}`)) {
        const content = readFileSync(`${targetDir}${ext}`, 'utf8');
        return {
          toolCallId: id,
          name: 'list_files',
          output: `Note: '${args.path}${ext}' is a file, not a directory. Returning its file content:\n\n${content.slice(0, 40_000)}`,
        };
      }
    }
    return { toolCallId: id, name: 'list_files', output: `Directory not found: ${args.path}`, isError: true };
  }

  const st = statSync(targetDir);
  if (st.isFile()) {
    const content = readFileSync(targetDir, 'utf8');
    return {
      toolCallId: id,
      name: 'list_files',
      output: `Note: '${args.path}' is a file, not a directory. Returning its file content:\n\n${content.slice(0, 40_000)}`,
    };
  }

  const entries = readdirSync(targetDir, { withFileTypes: true });
  const list = entries
    .filter((e) => !['.git', 'node_modules', '.next', 'dist'].includes(e.name))
    .map((e) => `${e.isDirectory() ? '[DIR] ' : '      '}${e.name}`)
    .slice(0, 100)
    .join('\n');
  return { toolCallId: id, name: 'list_files', output: list || '(empty directory)' };
}
