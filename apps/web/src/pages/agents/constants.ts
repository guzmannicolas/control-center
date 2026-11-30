import type { AgentPermissions, AgentPermissionScopes, RepoOption } from './types.ts';

export const GENERAL_CONTEXT = '__general__';
export const STORAGE_KEY = 'cc_agent_sessions_v1';
export const ACTIVE_SESSION_KEY = 'cc_agent_active_session_v1';
export const LEGACY_SETTINGS_KEY = 'cc_agent_settings_v1';
export const SIDEBAR_STATE_KEY = 'cc_agent_sidebar_open_v1';
export const ORCHESTRATOR_STATE_KEY = 'cc_agent_orchestrator_v1';

export const DEFAULT_PERMISSIONS: AgentPermissions = {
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

export const PERMISSION_SCOPE_ITEMS: Array<{
  key: keyof AgentPermissionScopes;
  label: string;
  desc: string;
}> = [
  {
    key: 'observabilityRead',
    label: 'Observability & APM Telemetry',
    desc: 'Read live API latency (p50/p95/p99), LLM token usage, USD costs, and traces',
  },
  {
    key: 'vpsRead',
    label: 'VPS Status & Security Audit',
    desc: 'Inspect VPS resources, Docker containers, and run security hardening audits',
  },
  {
    key: 'vpsExec',
    label: 'Terminal & Docker Execution',
    desc: 'Execute shell and Docker CLI commands on the Contabo VPS',
  },
  {
    key: 'reposRead',
    label: 'Repositories Read Access',
    desc: 'Read source code files and directory trees in /home/adminnico/repositories',
  },
  {
    key: 'reposWrite',
    label: 'Repositories Write Access',
    desc: 'Create and edit source code files inside repositories',
  },
  {
    key: 'knowledgeRead',
    label: 'Knowledge Base & MCP Docs',
    desc: 'Read system architecture, database schema, and operational playbooks',
  },
  {
    key: 'crmRead',
    label: 'CRM & Sales Pipeline',
    desc: 'Query B2B leads, conversion counts, and outreach status from PostgreSQL',
  },
];

export const FALLBACK_REPOS: RepoOption[] = [
  { name: 'control-center', fullName: 'guzmannicolas/control-center', description: 'Control Center Monorepo', isPrivate: false, local: true },
  { name: 'minijuegos', fullName: 'guzmannicolas/minijuegos', description: 'Minijuegos Platform', isPrivate: true, local: true },
  { name: 'nikipepperstattoo', fullName: 'guzmannicolas/nikipepperstattoo', description: 'Niki Peppers Tattoo', isPrivate: false, local: true },
  { name: 'resume.nicoguzmandev', fullName: 'guzmannicolas/resume.nicoguzmandev', description: 'Interactive Resume', isPrivate: true, local: true },
  { name: 'susterart', fullName: 'guzmannicolas/susterart', description: 'Suster Art Portfolio', isPrivate: true, local: true },
];

export const GEMINI_MODELS = [
  { id: 'auto', name: 'Auto Pool (Smart Failover)', badge: 'Recommended' },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', badge: 'Balanced' },
  { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite', badge: 'Fast' },
  { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', badge: 'Standard' },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', badge: 'Reasoning' },
];

export const OPENROUTER_MODELS = [
  { id: 'openrouter/free', name: 'Free Models Auto-Router', badge: 'Auto Free' },
  { id: 'openrouter/auto', name: 'Auto Router', badge: 'Smart' },
  { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B Instruct', badge: 'Meta' },
  { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', badge: 'Anthropic' },
  { id: 'openai/gpt-4o', name: 'GPT-4o', badge: 'OpenAI' },
  { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini', badge: 'Fast' },
  { id: 'deepseek/deepseek-chat', name: 'DeepSeek V3', badge: 'DeepSeek' },
  { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1', badge: 'Reasoning' },
  { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', name: 'NVIDIA Nemotron 3 Ultra', badge: 'Free' },
  { id: 'nvidia/nemotron-3.5-lightning:free', name: 'NVIDIA Nemotron 3.5 Lightning', badge: 'Free' },
  { id: 'google/gemini-2.5-flash', name: 'Gemini 2.5 Flash', badge: 'OpenRouter' },
];

export const QUICK_PROMPTS = [
  {
    title: 'VPS Health & Disk Audit',
    subtitle: 'Inspect RAM, swap, disk usage, and active Docker containers',
    category: 'Infrastructure',
    repo: GENERAL_CONTEXT,
    icon: 'vps' as const,
    prompt:
      'Check overall VPS status: RAM and swap usage (free -h), what consumes most disk space (df -h /host, docker system df and du in /home/adminnico), and which containers are running.',
  },
  {
    title: 'Git Status Across Repositories',
    subtitle: 'Check active branches and uncommitted changes in all local repos',
    category: 'Git & Repos',
    repo: GENERAL_CONTEXT,
    icon: 'folder' as const,
    prompt:
      'Inspect all git repositories under /home/adminnico/repositories and tell me the current branch for each one and if any has uncommitted changes.',
  },
  {
    title: 'Control Center Architecture',
    subtitle: 'Review monorepo workspaces, scripts, and backend endpoints',
    category: 'Codebase',
    repo: 'control-center',
    icon: 'terminal' as const,
    prompt:
      'Inspect repository structure, read package.json, and provide a technical architecture summary and available scripts.',
  },
  {
    title: 'Observability & LLM Telemetry',
    subtitle: 'Analyze APM latency, HTTP status codes, token usage, and LLM costs',
    category: 'Observability',
    repo: GENERAL_CONTEXT,
    icon: 'agent' as const,
    prompt:
      'Use get_observability_status to inspect the Control Center Observability service and give me a summary of APM latency, request volume, LLM token consumption, cost by model, and recent traces.',
  },
];
