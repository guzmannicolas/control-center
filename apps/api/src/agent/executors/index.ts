import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AgentToolCall, AgentToolResult, AgentPermissions } from '../types.js';
import { checkPermission, DEFAULT_AGENT_PERMISSIONS } from '../permissions.js';
import { executeReadFile, executeWriteFile, executeEditFile, executeListFiles } from './fs.js';
import { executeRunCommand } from './shell.js';
import {
  executeObservabilityStatus,
  executeKnowledgeContext,
  executeVpsSecurityAudit,
  executeCrmLeadsSummary,
} from './services.js';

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

  const denialReason = checkPermission(name, args, permissions);
  if (denialReason) {
    return { toolCallId: id, name, output: denialReason, isError: true };
  }

  try {
    switch (name) {
      case 'read_file':
        return executeReadFile(repo, id, args);

      case 'write_file':
        return executeWriteFile(repo, id, args);

      case 'edit_file':
        return executeEditFile(repo, id, args);

      case 'list_files':
        return executeListFiles(repo, id, args);

      case 'run_command':
        return await executeRunCommand(repo, id, args);

      case 'get_observability_status':
        return await executeObservabilityStatus(id, prisma);

      case 'get_knowledge_context':
        return executeKnowledgeContext(id, args);

      case 'get_vps_security_audit':
        return await executeVpsSecurityAudit(id);

      case 'get_crm_leads_summary':
        return await executeCrmLeadsSummary(id, prisma);

      default:
        return { toolCallId: id, name, output: `Unknown tool: ${name}`, isError: true };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { toolCallId: id, name, output: `Error: ${msg}`, isError: true };
  }
}
