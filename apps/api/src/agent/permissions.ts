import type { AgentPermissions, AgentPermissionMode, AgentPermissionScopes } from './types.js';
import { isCommandMutating } from './sandbox.js';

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

export function checkPermission(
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
