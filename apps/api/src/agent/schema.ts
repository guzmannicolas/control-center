import { type FunctionDeclaration, Type } from '@google/genai';
import type { UniversalToolDefinition } from './types.js';

export const TOOL_DEFINITIONS: readonly UniversalToolDefinition[] = [
  {
    name: 'read_file',
    description:
      'Read the text content of a file. In General context, paths can start with "control-center/..." or "repositories/control-center/...".',
    properties: {
      path: { type: 'string', description: 'Relative or absolute path to the file' },
    },
    required: ['path'],
  },
  {
    name: 'write_file',
    description: 'Create a new file or completely overwrite an existing file.',
    properties: {
      path: { type: 'string', description: 'Relative path to the file' },
      content: { type: 'string', description: 'Content to write' },
    },
    required: ['path', 'content'],
  },
  {
    name: 'edit_file',
    description: 'Replace an exact target snippet in a file with a replacement snippet.',
    properties: {
      path: { type: 'string', description: 'Relative path to the file' },
      target: { type: 'string', description: 'Exact string to be replaced' },
      replacement: { type: 'string', description: 'Replacement string' },
    },
    required: ['path', 'target', 'replacement'],
  },
  {
    name: 'list_files',
    description: 'List files and directories in a path (use empty string for repositories root).',
    properties: {
      path: { type: 'string', description: 'Relative path to directory (empty for root)' },
    },
  },
  {
    name: 'run_command',
    description: 'Run a shell command on the VPS (e.g. git status, free -h, df -h, docker ps, docker logs).',
    properties: {
      command: { type: 'string', description: 'Shell command string to execute' },
    },
    required: ['command'],
  },
  {
    name: 'get_observability_status',
    description:
      'Query live Control Center Observability service: APM HTTP metrics (latency p50/p95/p99, status codes, slow routes), LLM telemetry (token consumption, USD cost by model, error rate), and recent LLM traces.',
    properties: {},
  },
  {
    name: 'get_knowledge_context',
    description:
      'Read Control Center Knowledge Base architecture docs, database schema, deployment playbooks, or agent skills.',
    properties: {
      slug: {
        type: 'string',
        description: 'Optional document slug (e.g. "architecture", "database-schema", "functions").',
      },
      topic: {
        type: 'string',
        description: 'Optional topic filter ("all", "architecture", "skills").',
      },
    },
  },
  {
    name: 'get_vps_security_audit',
    description:
      'Run a live VPS Security Hardening Audit checking SSH config, UFW firewall, Fail2ban, Docker privileges, and OS updates.',
    properties: {},
  },
  {
    name: 'get_crm_leads_summary',
    description:
      'Query live B2B Sales & Leads statistics from PostgreSQL (counts by status, leads without websites, recent leads).',
    properties: {},
  },
] as const;

export function toGeminiTools(): FunctionDeclaration[] {
  return TOOL_DEFINITIONS.map((tool) => {
    const props: Record<string, { type: Type; description: string }> = {};
    for (const [key, prop] of Object.entries(tool.properties)) {
      props[key] = {
        type: prop.type === 'string' ? Type.STRING : Type.OBJECT,
        description: prop.description,
      };
    }

    return {
      name: tool.name,
      description: tool.description,
      parameters: {
        type: Type.OBJECT,
        properties: props,
        ...(tool.required && tool.required.length > 0 ? { required: tool.required } : {}),
      },
    } as FunctionDeclaration;
  });
}

export interface OpenRouterToolSchema {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, { type: string; description: string }>;
      required?: string[];
    };
  };
}

export function toOpenRouterTools(): OpenRouterToolSchema[] {
  return TOOL_DEFINITIONS.map((tool) => {
    const props: Record<string, { type: string; description: string }> = {};
    for (const [key, prop] of Object.entries(tool.properties)) {
      props[key] = {
        type: prop.type,
        description: prop.description,
      };
    }

    return {
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: {
          type: 'object',
          properties: props,
          ...(tool.required && tool.required.length > 0 ? { required: tool.required } : {}),
        },
      },
    };
  });
}
