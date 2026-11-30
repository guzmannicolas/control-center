import { getVaultSecretValue } from '../vault/vault.js';
import { normalizeAgentPermissions } from './permissions.js';
import type { AgentPermissions } from './types.js';

/** Reads the RBAC configuration saved from the UI (stored in the encrypted vault). */
export function loadStoredPermissions(): AgentPermissions {
  const raw = getVaultSecretValue('AGENT_PERMISSIONS_JSON');
  if (!raw) return normalizeAgentPermissions(null);
  try {
    return normalizeAgentPermissions(JSON.parse(raw) as Partial<AgentPermissions>);
  } catch {
    return normalizeAgentPermissions(null);
  }
}

export function getProviderApiKey(provider: 'gemini' | 'openrouter'): string | undefined {
  return getVaultSecretValue(provider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'GEMINI_API_KEY');
}
