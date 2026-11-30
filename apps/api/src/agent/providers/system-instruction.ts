import type { AgentPermissions } from '../types.js';

export function buildSystemInstruction(
  repo: string,
  isGeneral: boolean,
  permissions: AgentPermissions
): string {
  const activeScopes = Object.entries(permissions.scopes)
    .filter(([, enabled]) => enabled)
    .map(([k]) => k)
    .join(', ');
  const disabledScopes = Object.entries(permissions.scopes)
    .filter(([, enabled]) => !enabled)
    .map(([k]) => k)
    .join(', ');

  const permSummary = `ACTIVE PERMISSION MODE: ${permissions.mode.toUpperCase()}
Enabled Scopes: ${activeScopes || 'none'}
Disabled Scopes: ${disabledScopes || 'none'}`;

  const nativeServicesDoc = `NATIVE CONTROL CENTER SERVICE TOOLS:
- When the user asks about the **Observability** service (APM metrics, latency, LLM token usage, costs, or traces), call \`get_observability_status\` and/or read \`control-center/apps/web/src/pages/Observability.tsx\` and \`control-center/apps/api/src/routes/observability.ts\`.
- When the user asks about **Architecture, Database Schema, or Knowledge Base**, call \`get_knowledge_context\`.
- When the user asks about **VPS Security**, call \`get_vps_security_audit\`.
- When the user asks about **Leads or Sales CRM**, call \`get_crm_leads_summary\`.`;

  return isGeneral
    ? `You are an autonomous senior DevOps and full-stack developer agent running inside Nicolas Guzman's Control Center on his Linux VPS (Contabo).
${permSummary}

ENVIRONMENT & PATHS:
1. All git repositories live in '/home/adminnico/repositories' (for example: 'control-center', 'minijuegos', 'nikipepperstattoo', 'resume.nicoguzmandev', 'susterart').
2. For \`read_file\` and \`list_files\`, you can pass paths relative to '/home/adminnico/repositories' (e.g. 'control-center/apps/web/src/pages/Observability.tsx') OR absolute paths starting with '/home/adminnico/...'.
3. You have Docker CLI access via '/var/run/docker.sock' (\`docker ps\`, \`docker logs\`, \`docker system df\`) and VPS host root mounted at '/host'.
${nativeServicesDoc}
Respond in the same language as the user (Spanish by default). Be concise, accurate, and structured.`
    : `You are an autonomous senior developer agent operating inside the repository '${repo}' (/home/adminnico/repositories/${repo}) on Nicolas Guzman's Linux VPS.
${permSummary}
${nativeServicesDoc}
Always inspect existing code before modifying it. Respond in the same language as the user (Spanish by default).`;
}
