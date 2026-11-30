import type { AgentVaultConfig } from './types.ts';
import { CheckIcon, CloseIcon, GearIcon } from '../../components/Icons.tsx';

interface AgentSettingsModalProps {
  provider: 'gemini' | 'openrouter';
  vaultConfig: AgentVaultConfig;
  savingSettings: boolean;
  onProviderChange: (p: 'gemini' | 'openrouter') => void;
  onSave: (geminiKey: string, openrouterKey: string) => void;
  onClose: () => void;
}

export function AgentSettingsModal({
  provider,
  vaultConfig,
  savingSettings,
  onProviderChange,
  onSave,
  onClose,
}: AgentSettingsModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-line">
          <div className="flex items-center gap-2">
            <GearIcon size={18} className="text-series" />
            <h3 className="text-base font-semibold text-ink">Provider & API Key Settings</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-page hover:text-ink transition cursor-pointer"
          >
            <CloseIcon />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const geminiKey = (form.elements.namedItem('geminiKey') as HTMLInputElement).value;
            const openrouterKey = (form.elements.namedItem('openrouterKey') as HTMLInputElement).value;
            onSave(geminiKey, openrouterKey);
          }}
          className="mt-4 flex flex-col gap-4 text-xs"
        >
          <div>
            <label className="block font-semibold text-ink mb-1.5">Active AI Provider</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onProviderChange('gemini')}
                className={`rounded-xl border px-3 py-2.5 text-center font-medium transition cursor-pointer ${
                  provider === 'gemini'
                    ? 'border-series bg-series/15 text-series font-semibold'
                    : 'border-line bg-page text-muted hover:text-ink'
                }`}
              >
                Google Gemini
              </button>
              <button
                type="button"
                onClick={() => onProviderChange('openrouter')}
                className={`rounded-xl border px-3 py-2.5 text-center font-medium transition cursor-pointer ${
                  provider === 'openrouter'
                    ? 'border-series bg-series/15 text-series font-semibold'
                    : 'border-line bg-page text-muted hover:text-ink'
                }`}
              >
                OpenRouter (Multi-LLM)
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-ink">OpenRouter API Key (VPS Vault)</label>
              {vaultConfig.openrouterConfigured ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-good/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-good">
                  <CheckIcon size={11} />
                  <span>Vault: {vaultConfig.openrouterMasked}</span>
                </span>
              ) : (
                <span className="rounded-md bg-line px-2 py-0.5 font-mono text-[10px] text-muted">
                  Not configured
                </span>
              )}
            </div>
            <input
              type="password"
              name="openrouterKey"
              defaultValue=""
              placeholder={
                vaultConfig.openrouterConfigured
                  ? 'Stored in VPS Vault — enter a new key only to replace it'
                  : 'sk-or-v1-...'
              }
              className="w-full rounded-xl border border-line bg-page px-3 py-2 text-ink placeholder:text-muted focus:border-series focus:outline-none"
            />
            <span className="text-[11px] text-muted mt-1 block">
              Encrypted with AES-256-GCM in the VPS Vault and shared across all your devices (never saved in browser localStorage).
            </span>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-ink">Gemini API Key (VPS Vault)</label>
              {vaultConfig.geminiConfigured ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-good/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-good">
                  <CheckIcon size={11} />
                  <span>Vault: {vaultConfig.geminiMasked}</span>
                </span>
              ) : (
                <span className="rounded-md bg-line px-2 py-0.5 font-mono text-[10px] text-muted">
                  Not configured
                </span>
              )}
            </div>
            <input
              type="password"
              name="geminiKey"
              defaultValue=""
              placeholder={
                vaultConfig.geminiConfigured
                  ? 'Stored in VPS Vault — enter a new key only to replace it'
                  : 'AIzaSy...'
              }
              className="w-full rounded-xl border border-line bg-page px-3 py-2 text-ink placeholder:text-muted focus:border-series focus:outline-none"
            />
            <span className="text-[11px] text-muted mt-1 block">
              Stored securely in the VPS Vault as <code>GEMINI_API_KEY</code>.
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-line mt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-line bg-page px-4 py-2 font-medium text-muted hover:text-ink transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSettings}
              className="rounded-xl bg-series px-5 py-2 font-semibold text-white hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
            >
              {savingSettings ? 'Saving to Vault...' : 'Save to Vault'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
