import type { AgentPermissions } from './types.ts';
import { PERMISSION_SCOPE_ITEMS } from './constants.ts';
import { CloseIcon, ShieldIcon } from '../../components/Icons.tsx';

interface AgentPermissionsModalProps {
  permissions: AgentPermissions;
  onUpdatePermissions: (perms: AgentPermissions) => void;
  onClose: () => void;
}

export function AgentPermissionsModal({
  permissions,
  onUpdatePermissions,
  onClose,
}: AgentPermissionsModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-line">
          <div className="flex items-center gap-2">
            <ShieldIcon size={18} className="text-series" />
            <div>
              <h3 className="text-base font-semibold text-ink">Agent Permissions & Access Control</h3>
              <p className="text-[11px] text-muted">
                Configure which Control Center services and execution capabilities the agent can access.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-page hover:text-ink transition cursor-pointer"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="mt-4 space-y-5 text-xs">
          {/* Execution Mode Selector */}
          <div>
            <label className="block font-semibold text-ink mb-2">Execution Mode</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  id: 'readonly' as const,
                  title: 'Read-Only',
                  desc: 'Inspect only. Blocks file edits & mutating commands.',
                },
                {
                  id: 'supervised' as const,
                  title: 'Supervised',
                  desc: 'Standard access within enabled scopes.',
                },
                {
                  id: 'autonomous' as const,
                  title: 'Autonomous',
                  desc: 'Full execution across all enabled scopes.',
                },
              ].map((m) => {
                const active = permissions.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onUpdatePermissions({
                        ...permissions,
                        mode: m.id,
                      })
                    }
                    className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition cursor-pointer ${
                      active
                        ? 'border-series bg-series/15 text-ink ring-1 ring-series/40'
                        : 'border-line bg-page text-muted hover:text-ink'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className={`font-semibold ${active ? 'text-series' : 'text-ink'}`}>
                        {m.title}
                      </span>
                      {active && <span className="size-1.5 rounded-full bg-series" />}
                    </div>
                    <span className="mt-1 text-[10.5px] leading-snug text-muted">{m.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Service Scopes Toggles */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="font-semibold text-ink">Service & Tool Permission Scopes</label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePermissions({
                      ...permissions,
                      scopes: {
                        observabilityRead: true,
                        vpsRead: true,
                        vpsExec: true,
                        reposRead: true,
                        reposWrite: true,
                        knowledgeRead: true,
                        crmRead: true,
                      },
                    })
                  }
                  className="text-series hover:underline cursor-pointer"
                >
                  Enable all
                </button>
                <span className="text-muted">·</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePermissions({
                      ...permissions,
                      mode: 'readonly',
                      scopes: {
                        observabilityRead: true,
                        vpsRead: true,
                        vpsExec: false,
                        reposRead: true,
                        reposWrite: false,
                        knowledgeRead: true,
                        crmRead: true,
                      },
                    })
                  }
                  className="text-muted hover:text-ink hover:underline cursor-pointer"
                >
                  Safe preset
                </button>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {PERMISSION_SCOPE_ITEMS.map((item) => {
                const enabled = permissions.scopes[item.key];
                return (
                  <div
                    key={item.key}
                    onClick={() =>
                      onUpdatePermissions({
                        ...permissions,
                        scopes: {
                          ...permissions.scopes,
                          [item.key]: !enabled,
                        },
                      })
                    }
                    className="flex items-center justify-between gap-3 rounded-xl border border-line bg-page px-3.5 py-2.5 hover:border-series/40 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-ink">{item.label}</div>
                      <div className="text-[11px] text-muted truncate">{item.desc}</div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        enabled ? 'bg-series' : 'bg-line'
                      }`}
                    >
                      <span
                        className={`inline-block size-3.5 transform rounded-full bg-white transition-transform ${
                          enabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-line">
            <span className="text-[11px] text-muted">
              Synced automatically to VPS Vault across all devices.
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-series px-5 py-2 font-semibold text-white hover:opacity-95 transition cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
