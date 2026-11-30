import { useState, useRef, useEffect } from 'react';
import type {
  AgentEvent,
  ChatMessage,
  ChatSession,
  RepoOption,
  AgentVaultConfig,
  AgentPermissions,
} from './agents/types.ts';
import {
  GENERAL_CONTEXT,
  STORAGE_KEY,
  ACTIVE_SESSION_KEY,
  LEGACY_SETTINGS_KEY,
  SIDEBAR_STATE_KEY,
  ORCHESTRATOR_STATE_KEY,
  DEFAULT_PERMISSIONS,
  FALLBACK_REPOS,
  GEMINI_MODELS,
  OPENROUTER_MODELS,
  QUICK_PROMPTS,
} from './agents/constants.ts';
import {
  AgentIcon,
  CloseIcon,
  FolderIcon,
  GearIcon,
  PlusIcon,
  ShieldIcon,
  TerminalIcon,
  VpsIcon,
} from '../components/Icons.tsx';
import {
  SidebarToggleIcon,
  MicIcon,
  SendArrowIcon,
  StopSquareIcon,
  ChevronDownIcon,
  GlobeIcon,
} from './agents/icons.tsx';
import { useVoiceDictation } from './agents/useVoiceDictation.ts';
import { AgentSidebar } from './agents/AgentSidebar.tsx';
import { AgentSettingsModal } from './agents/AgentSettingsModal.tsx';
import { AgentPermissionsModal } from './agents/AgentPermissionsModal.tsx';
import { AgentMessageItem } from './agents/AgentMessageItem.tsx';

function loadLocalSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalSessions(sessions: ChatSession[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // ignore
  }
}

function purgeLegacyLocalStorageSecrets() {
  try {
    localStorage.removeItem(LEGACY_SETTINGS_KEY);
  } catch {
    // ignore
  }
}

export function AgentsPage() {
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadLocalSessions());
  const [repos, setRepos] = useState<RepoOption[]>(FALLBACK_REPOS);
  const [vaultConfig, setVaultConfig] = useState<AgentVaultConfig>({
    defaultProvider: 'gemini',
    geminiConfigured: true,
    geminiMasked: null,
    openrouterConfigured: false,
    openrouterMasked: null,
    permissions: DEFAULT_PERMISSIONS,
  });
  const [permissions, setPermissions] = useState<AgentPermissions>(DEFAULT_PERMISSIONS);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showPermissionsModal, setShowPermissionsModal] = useState<boolean>(false);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_STATE_KEY);
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState<boolean>(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<string>(() => {
    const savedActive = localStorage.getItem(ACTIVE_SESSION_KEY);
    const local = loadLocalSessions();
    if (savedActive && local.some((s) => s.id === savedActive)) return savedActive;
    return local[0]?.id ?? `session-${Date.now()}`;
  });

  const activeSession = sessions.find((s) => s.id === sessionId);

  const [provider, setProvider] = useState<'gemini' | 'openrouter'>(
    activeSession?.provider ?? 'gemini'
  );
  const [repo, setRepo] = useState<string>(activeSession?.repo ?? GENERAL_CONTEXT);
  const [model, setModel] = useState<string>(
    activeSession?.model ?? (provider === 'openrouter' ? 'meta-llama/llama-3.3-70b-instruct' : 'auto')
  );
  const [input, setInput] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>(activeSession?.messages ?? []);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [expandedActivity, setExpandedActivity] = useState<Record<string, boolean>>({});
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

  const [orchestrator, setOrchestrator] = useState<{ enabled: boolean; free: boolean; allowPrivate: boolean }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ORCHESTRATOR_STATE_KEY) ?? 'null');
      if (saved && typeof saved === 'object') {
        return { enabled: !!saved.enabled, free: !!saved.free, allowPrivate: !!saved.allowPrivate };
      }
    } catch {
      // ignore
    }
    return { enabled: false, free: false, allowPrivate: false };
  });

  useEffect(() => {
    try {
      localStorage.setItem(ORCHESTRATOR_STATE_KEY, JSON.stringify(orchestrator));
    } catch {
      // ignore
    }
  }, [orchestrator]);

  const { isListening, toggleListening } = useVoiceDictation(input, setInput);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:4101';

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STATE_KEY, String(sidebarOpen));
    } catch {
      // ignore
    }
  }, [sidebarOpen]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    purgeLegacyLocalStorageSecrets();
    let active = true;

    fetch(`${BASE}/api/agent/config`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: AgentVaultConfig | null) => {
        if (!active || !cfg) return;
        setVaultConfig(cfg);
        if (cfg.permissions) setPermissions(cfg.permissions);
        if (!activeSession?.provider) {
          setProvider(cfg.defaultProvider);
          if (cfg.defaultProvider === 'openrouter') {
            setModel((prev) =>
              OPENROUTER_MODELS.some((m) => m.id === prev) ? prev : 'meta-llama/llama-3.3-70b-instruct'
            );
          } else {
            setModel((prev) => (GEMINI_MODELS.some((m) => m.id === prev) ? prev : 'auto'));
          }
        }
      })
      .catch(() => {});

    fetch(`${BASE}/api/agent/repos`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { repos?: RepoOption[] } | null) => {
        if (active && data?.repos && data.repos.length > 0) {
          setRepos(data.repos);
        }
      })
      .catch(() => {});

    fetch(`${BASE}/api/agent/sessions`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { sessions?: ChatSession[] } | null) => {
        if (!active || !data?.sessions || data.sessions.length === 0) return;
        setSessions((prev) => {
          const map = new Map<string, ChatSession>();
          for (const s of data.sessions!) map.set(s.id, s);
          for (const s of prev) {
            const existing = map.get(s.id);
            if (!existing || s.messages.length >= existing.messages.length) {
              map.set(s.id, s);
            }
          }
          const merged = Array.from(map.values()).sort((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt)
          );
          saveLocalSessions(merged);
          return merged;
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [BASE]);

  useEffect(() => {
    localStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
    if (messages.length === 0) return;

    const firstUserMsg = messages.find((m) => m.role === 'user');
    const autoTitle = firstUserMsg
      ? firstUserMsg.text.length > 42
        ? firstUserMsg.text.slice(0, 42) + '...'
        : firstUserMsg.text
      : 'New conversation';

    const updatedSession: ChatSession = {
      id: sessionId,
      title: activeSession?.title ?? autoTitle,
      repo,
      provider,
      model,
      updatedAt: new Date().toISOString(),
      messages,
    };

    setSessions((prev) => {
      const filtered = prev.filter((s) => s.id !== sessionId);
      const next = [updatedSession, ...filtered];
      saveLocalSessions(next);
      return next;
    });

    fetch(`${BASE}/api/agent/sessions/${sessionId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(updatedSession),
    }).catch(() => {});
  }, [messages, sessionId, repo, provider, model, BASE]);

  useEffect(() => {
    if (messages.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isRunning]);

  function handleProviderChange(newProvider: 'gemini' | 'openrouter') {
    setProvider(newProvider);
    if (newProvider === 'openrouter') {
      if (!OPENROUTER_MODELS.some((m) => m.id === model)) {
        setModel('meta-llama/llama-3.3-70b-instruct');
      }
    } else {
      if (!GEMINI_MODELS.some((m) => m.id === model)) {
        setModel('auto');
      }
    }
    fetch(`${BASE}/api/agent/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ provider: newProvider }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: AgentVaultConfig | null) => {
        if (cfg) setVaultConfig(cfg);
      })
      .catch(() => {});
  }

  async function handleSaveSettings(newGeminiKey: string, newOpenRouterKey: string) {
    setSavingSettings(true);
    try {
      const res = await fetch(`${BASE}/api/agent/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          provider,
          geminiApiKey: newGeminiKey.trim() || undefined,
          openrouterApiKey: newOpenRouterKey.trim() || undefined,
        }),
      });
      if (res.ok) {
        const cfg = (await res.json()) as AgentVaultConfig;
        setVaultConfig(cfg);
        if (cfg.permissions) setPermissions(cfg.permissions);
      }
    } catch {
      // ignore
    } finally {
      setSavingSettings(false);
      setShowSettingsModal(false);
    }
  }

  function handleUpdatePermissions(nextPerms: AgentPermissions) {
    setPermissions(nextPerms);
    fetch(`${BASE}/api/agent/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ permissions: nextPerms }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: AgentVaultConfig | null) => {
        if (cfg) {
          setVaultConfig(cfg);
          if (cfg.permissions) setPermissions(cfg.permissions);
        }
      })
      .catch(() => {});
  }

  function handleStop() {
    abortControllerRef.current?.abort();
    setIsRunning(false);
  }

  function handleSelectSession(targetId: string) {
    if (isRunning) handleStop();
    const found = sessions.find((s) => s.id === targetId);
    if (found) {
      setSessionId(found.id);
      setRepo(found.repo || GENERAL_CONTEXT);
      if (found.provider) setProvider(found.provider);
      setModel(found.model || 'auto');
      setMessages(found.messages || []);
      setMobileHistoryOpen(false);
    }
  }

  function handleNewChat() {
    if (isRunning) handleStop();
    const newId = `session-${Date.now()}`;
    setSessionId(newId);
    setMessages([]);
    setInput('');
    setMobileHistoryOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 50);
  }

  function handleDeleteSession(idToDelete: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    if (isRunning && idToDelete === sessionId) handleStop();
    const remaining = sessions.filter((s) => s.id !== idToDelete);
    setSessions(remaining);
    saveLocalSessions(remaining);

    fetch(`${BASE}/api/agent/sessions/${idToDelete}`, {
      method: 'DELETE',
      credentials: 'include',
    }).catch(() => {});

    if (idToDelete === sessionId) {
      if (remaining.length > 0 && remaining[0]) {
        handleSelectSession(remaining[0].id);
      } else {
        handleNewChat();
      }
    }
  }

  function handleRenameSession(targetId: string, newTitle: string) {
    const trimmed = newTitle.trim();
    if (!trimmed) return;

    setSessions((prev) => {
      const next = prev.map((s) => (s.id === targetId ? { ...s, title: trimmed } : s));
      saveLocalSessions(next);
      const updated = next.find((s) => s.id === targetId);
      if (updated) {
        fetch(`${BASE}/api/agent/sessions/${targetId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(updated),
        }).catch(() => {});
      }
      return next;
    });
  }

  function copyMessageText(msgId: string, text: string) {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedMsgId(msgId);
    setTimeout(() => setCopiedMsgId(null), 1800);
  }

  async function sendPrompt(rawText: string, overrideRepo?: string) {
    const trimmed = rawText.trim();
    if (!trimmed || isRunning) return;

    if (isListening) toggleListening();

    const targetRepo = overrideRepo ?? repo;
    if (overrideRepo && overrideRepo !== repo) {
      setRepo(overrideRepo);
    }

    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `assistant-${Date.now() + 1}`;
    const contextLabel = targetRepo === GENERAL_CONTEXT ? 'General / VPS' : `${targetRepo}`;

    const history = messages
      .filter((m) => m.text.trim().length > 0)
      .map((m) => ({
        role: (m.role === 'user' ? 'user' : 'model') as 'user' | 'model',
        text: m.text,
      }));

    const nowIso = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      text: trimmed,
      contextLabel,
      events: [],
      status: 'done',
      createdAt: nowIso,
    };

    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      contextLabel,
      events: [],
      status: 'streaming',
      createdAt: nowIso,
    };

    // Orchestrator mode: hand the goal to a background run instead of streaming a single agent loop.
    if (orchestrator.enabled) {
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setInput('');
      try {
        const res = await fetch(`${BASE}/api/agent/runs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            goal: trimmed,
            repo: targetRepo,
            plannerProvider: provider,
            plannerModel: model === 'auto' ? undefined : model,
            useFreeModels: orchestrator.free,
            allowFreeForPrivate: orchestrator.allowPrivate,
          }),
        });
        const data = (await res.json().catch(() => null)) as { run?: { id: string }; error?: string } | null;
        if (!res.ok || !data?.run) throw new Error(data?.error ?? `HTTP error ${res.status}`);
        const newRunId = data.run.id;
        setMessages((prev) => prev.map((m) => (m.id === assistantMsgId ? { ...m, runId: newRunId } : m)));
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, status: 'error', text: errorMsg } : m))
        );
      }
      return;
    }

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput('');
    setIsRunning(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch(`${BASE}/api/agent/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          repo: targetRepo,
          instruction: trimmed,
          provider,
          model,
          history,
        }),
      });

      if (!res.ok) {
        let errContent = `HTTP error ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.error) errContent = errJson.error;
        } catch {
          // ignore
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, status: 'error', text: errContent } : m
          )
        );
        setIsRunning(false);
        return;
      }

      if (!res.body) {
        setIsRunning(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() ?? '';

        for (const block of lines) {
          const trimmedLine = block.trim();
          if (!trimmedLine.startsWith('data: ')) continue;
          const jsonStr = trimmedLine.replace('data: ', '').trim();
          if (!jsonStr) continue;

          try {
            const event: AgentEvent = JSON.parse(jsonStr);
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantMsgId) return m;

                const nextEvents = [...m.events, event];
                let nextText = m.text;
                let nextStatus = m.status;

                if (event.type === 'final') {
                  nextText = event.content;
                  nextStatus = 'done';
                } else if (event.type === 'error') {
                  nextText = event.content;
                  nextStatus = 'error';
                }

                return {
                  ...m,
                  events: nextEvents,
                  text: nextText,
                  status: nextStatus,
                };
              })
            );
          } catch {
            // ignore JSON parse error in streaming chunks
          }
        }
      }
    } catch (err: unknown) {
      if ((err as Error)?.name !== 'AbortError') {
        const errorMsg = err instanceof Error ? err.message : String(err);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, status: 'error', text: `Error: ${errorMsg}` } : m
          )
        );
      }
    } finally {
      setIsRunning(false);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId && m.status === 'streaming' ? { ...m, status: 'done' } : m
        )
      );
    }
  }

  const localRepos = repos.filter((r) => r.local);
  const cloudRepos = repos.filter((r) => !r.local);
  const currentModelList = provider === 'openrouter' ? OPENROUTER_MODELS : GEMINI_MODELS;
  const currentModelName = currentModelList.find((m) => m.id === model)?.name ?? model;

  return (
    <div className="relative flex flex-1 h-full w-full overflow-hidden bg-page text-ink">
      {/* Settings Modal */}
      {showSettingsModal && (
        <AgentSettingsModal
          provider={provider}
          vaultConfig={vaultConfig}
          savingSettings={savingSettings}
          onProviderChange={handleProviderChange}
          onSave={handleSaveSettings}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {/* Permissions & Access Control Modal */}
      {showPermissionsModal && (
        <AgentPermissionsModal
          permissions={permissions}
          onUpdatePermissions={handleUpdatePermissions}
          onClose={() => setShowPermissionsModal(false)}
        />
      )}

      {/* Mobile Slide-Over History Sidebar */}
      {mobileHistoryOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileHistoryOpen(false)}
          />
          <div className="relative flex w-72 max-w-[80vw] flex-col bg-surface shadow-2xl">
            <div className="flex items-center justify-between p-3 border-b border-line">
              <span className="text-xs font-semibold text-ink">Conversations</span>
              <button
                type="button"
                onClick={() => setMobileHistoryOpen(false)}
                className="rounded-lg p-1 text-muted hover:text-ink cursor-pointer"
              >
                <CloseIcon />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              <AgentSidebar
                sessions={sessions}
                activeSessionId={sessionId}
                onSelectSession={handleSelectSession}
                onNewChat={handleNewChat}
                onDeleteSession={handleDeleteSession}
                onRenameSession={handleRenameSession}
                onCloseSidebar={() => setMobileHistoryOpen(false)}
                onOpenSettings={() => {
                  setMobileHistoryOpen(false);
                  setShowSettingsModal(true);
                }}
                provider={provider}
                model={model}
                modelName={currentModelName}
              />
            </div>
          </div>
        </div>
      )}

      {/* Desktop Collapsible Left History Sidebar */}
      <aside
        className={`hidden md:flex shrink-0 flex-col border-r border-line transition-all duration-200 overflow-hidden ${
          sidebarOpen ? 'md:w-64' : 'md:w-0 md:border-r-0'
        }`}
      >
        {sidebarOpen && (
          <AgentSidebar
            sessions={sessions}
            activeSessionId={sessionId}
            onSelectSession={handleSelectSession}
            onNewChat={handleNewChat}
            onDeleteSession={handleDeleteSession}
            onRenameSession={handleRenameSession}
            onCloseSidebar={() => setSidebarOpen(false)}
            onOpenSettings={() => setShowSettingsModal(true)}
            provider={provider}
            model={model}
            modelName={currentModelName}
          />
        )}
      </aside>

      {/* Main Chat Interface */}
      <div className="flex flex-1 flex-col h-full min-w-0 overflow-hidden">
        {/* Top Floating Control Bar */}
        <header className="flex h-13 shrink-0 items-center justify-between border-b border-line px-3 sm:px-4 bg-surface/80 backdrop-blur-md">
          {/* Left Controls: Sidebar toggle + Title & Context Selector */}
          <div className="flex items-center gap-2 min-w-0">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Open sidebar"
                className="hidden md:flex size-8 items-center justify-center rounded-xl border border-line bg-page text-muted hover:text-ink hover:border-series/50 transition cursor-pointer"
              >
                <SidebarToggleIcon size={15} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              title="Open history"
              className="flex md:hidden size-8 items-center justify-center rounded-xl border border-line bg-page text-muted hover:text-ink transition cursor-pointer"
            >
              <SidebarToggleIcon size={15} />
            </button>

            {/* Model Selector Pill */}
            <div className="relative flex items-center">
              <select
                aria-label="Select AI Model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={isRunning}
                className="appearance-none rounded-xl border border-line bg-surface pl-3 pr-7 py-1.5 text-xs font-medium text-ink-2 hover:text-ink hover:border-series/50 focus:border-series focus:outline-none transition cursor-pointer max-w-[140px] sm:max-w-[190px] truncate"
              >
                {currentModelList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.badge ? `(${m.badge})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDownIcon size={13} className="pointer-events-none absolute right-2.5 text-muted" />
            </div>

            {/* Context Selector Pill */}
            <div className="relative flex items-center">
              <select
                aria-label="Select Target Context or Repository"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                disabled={isRunning}
                className="appearance-none rounded-xl border border-line bg-surface pl-3 pr-7 py-1.5 text-xs font-medium text-ink-2 hover:text-ink hover:border-series/50 focus:border-series focus:outline-none transition cursor-pointer max-w-[155px] sm:max-w-[210px] truncate"
              >
                <option value={GENERAL_CONTEXT}>General (VPS & Docker)</option>
                <optgroup label={`Local VPS Repositories (${localRepos.length})`}>
                  {localRepos.map((r) => (
                    <option key={r.name} value={r.name}>
                      VPS: {r.name}
                    </option>
                  ))}
                </optgroup>
                {cloudRepos.length > 0 && (
                  <optgroup label={`GitHub Cloud (${cloudRepos.length})`}>
                    {cloudRepos.map((r) => (
                      <option key={r.name} value={r.name}>
                        GitHub: {r.name} {r.isPrivate ? '(Private)' : ''}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <ChevronDownIcon size={13} className="pointer-events-none absolute right-2.5 text-muted" />
            </div>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-xl border border-line bg-surface p-0.5 text-[11px] font-medium">
              {(
                [
                  {
                    key: 'enabled' as const,
                    label: 'Orchestrator',
                    title: 'Plan with the selected model and delegate sub-tasks to worker models in the background',
                    show: true,
                  },
                  {
                    key: 'free' as const,
                    label: 'Free workers',
                    title: 'Workers use free-tier models (Gemini free quota, OpenRouter :free) with automatic rate limiting',
                    show: orchestrator.enabled,
                  },
                  {
                    key: 'allowPrivate' as const,
                    label: 'Private data',
                    title: 'Allow free providers to receive VPS and private repo content (they may log prompts)',
                    show: orchestrator.enabled && orchestrator.free,
                  },
                ]
              )
                .filter((o) => o.show)
                .map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    title={o.title}
                    onClick={() => setOrchestrator((prev) => ({ ...prev, [o.key]: !prev[o.key] }))}
                    className={`rounded-lg px-2 py-1 transition cursor-pointer ${
                      orchestrator[o.key] ? 'bg-series/15 text-series' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleNewChat}
                title="Start a new chat"
                className="hidden sm:flex items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:text-ink hover:border-series/40 transition cursor-pointer"
              >
                <PlusIcon size={13} />
                <span>New</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPermissionsModal(true)}
              title="Agent Permissions & Service Scopes"
              className="flex items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:text-ink hover:border-series/40 transition cursor-pointer"
            >
              <ShieldIcon size={14} className="text-series" />
              <span className="hidden sm:inline capitalize">{permissions.mode}</span>
              <span className="rounded bg-page px-1.5 py-0.2 font-mono text-[10px] text-muted">
                {Object.values(permissions.scopes).filter(Boolean).length}/
                {Object.keys(permissions.scopes).length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              title="Provider & API Settings"
              className="flex items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:text-ink hover:border-series/40 transition cursor-pointer"
            >
              <GearIcon size={14} />
              <span className="hidden sm:inline">{provider === 'openrouter' ? 'OpenRouter' : 'Gemini'}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Conversation Stream */}
        <div className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            /* ChatGPT-Style Empty State Hero */
            <div className="mx-auto flex min-h-full max-w-3xl flex-col items-center justify-center px-4 py-10 text-center">
              <div className="mb-4 flex size-12 items-center justify-center rounded-2xl border border-line bg-surface text-series shadow-sm">
                <AgentIcon />
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
                What can I help you inspect or build?
              </h1>
              <p className="mt-2 max-w-lg text-xs sm:text-sm text-muted leading-relaxed">
                Autonomous infrastructure & codebase agent connected to your Contabo VPS, Docker engine, and GitHub repositories.
              </p>

              {/* 2x2 Starter Prompt Cards */}
              <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2 text-left">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.title}
                    type="button"
                    onClick={() => void sendPrompt(q.prompt, q.repo)}
                    className="group flex flex-col justify-between rounded-2xl border border-line bg-surface/70 p-4 hover:border-series/50 hover:bg-surface shadow-2xs transition cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink group-hover:text-series transition">
                          {q.icon === 'vps' && <VpsIcon size={14} className="text-series" />}
                          {q.icon === 'folder' && <FolderIcon size={14} className="text-series" />}
                          {q.icon === 'terminal' && <TerminalIcon />}
                          {q.icon === 'agent' && <AgentIcon />}
                          <span>{q.title}</span>
                        </span>
                        <span className="rounded-md border border-line bg-page px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {q.category}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-muted leading-relaxed">
                        {q.subtitle}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Active Conversation Thread */
            <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:py-8">
              {messages.map((m) => (
                <AgentMessageItem
                  key={m.id}
                  message={m}
                  isActivityOpen={
                    Boolean(
                      expandedActivity[m.id] !== undefined
                        ? expandedActivity[m.id]
                        : m.status === 'streaming'
                    )
                  }
                  expandedTools={expandedTools}
                  isCopied={copiedMsgId === m.id}
                  onToggleActivity={() =>
                    setExpandedActivity((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                  }
                  onToggleTool={(toolKey) =>
                    setExpandedTools((prev) => ({ ...prev, [toolKey]: !prev[toolKey] }))
                  }
                  onCopy={(text) => copyMessageText(m.id, text)}
                  apiBase={BASE}
                  onRunFinished={(text, status) =>
                    setMessages((prev) =>
                      prev.map((x) => (x.id === m.id && x.status === 'streaming' ? { ...x, text, status } : x))
                    )
                  }
                />
              ))}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Bottom Floating Composer */}
        <div className="shrink-0 bg-gradient-to-t from-page via-page to-transparent px-3 sm:px-5 pb-3 pt-1">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(input);
            }}
            className="mx-auto max-w-3xl"
          >
            <div
              className={`rounded-2xl border bg-surface p-2.5 shadow-md transition-all ${
                isListening
                  ? 'border-critical ring-2 ring-critical/20'
                  : 'border-line focus-within:border-series/70 focus-within:ring-2 focus-within:ring-series/15'
              }`}
            >
              {isListening && (
                <div className="mb-2 flex items-center justify-between rounded-xl bg-critical/10 px-3 py-1.5 text-xs font-medium text-critical">
                  <div className="flex items-center gap-2">
                    <span className="size-2 animate-ping rounded-full bg-critical" />
                    <span>Listening to voice dictation... Speak clearly, then pause to insert text.</span>
                  </div>
                  <button
                    type="button"
                    onClick={toggleListening}
                    className="underline font-semibold cursor-pointer"
                  >
                    Stop
                  </button>
                </div>
              )}

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendPrompt(input);
                  }
                }}
                placeholder={
                  repo === GENERAL_CONTEXT
                    ? 'Message Control Center Agent (inspect VPS, Docker, databases, or logs)...'
                    : `Ask anything or run tasks on repository "${repo}"...`
                }
                disabled={isRunning}
                className="max-h-44 min-h-[38px] w-full resize-none bg-transparent px-2 py-1 text-sm text-ink placeholder:text-muted focus:outline-none"
              />

              {/* Composer Bottom Toolbar */}
              <div className="mt-1.5 flex items-center justify-between gap-2 pt-1.5 border-t border-line/60">
                <div className="flex items-center gap-1.5 text-[11px] text-muted overflow-x-auto">
                  <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-page px-2 py-1 font-mono text-[10.5px] text-ink-2">
                    <GlobeIcon size={12} />
                    <span>{repo === GENERAL_CONTEXT ? 'VPS / Docker' : repo}</span>
                  </span>
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-line bg-page px-2 py-1 font-mono text-[10.5px] text-muted">
                    {currentModelName}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Voice Dictation Button */}
                  <button
                    type="button"
                    onClick={toggleListening}
                    disabled={isRunning}
                    title={isListening ? 'Stop voice dictation' : 'Voice dictation'}
                    className={`flex size-8 items-center justify-center rounded-full border transition cursor-pointer ${
                      isListening
                        ? 'border-critical bg-critical text-white animate-pulse'
                        : 'border-line bg-page text-ink-2 hover:border-series/50 hover:text-ink disabled:opacity-40'
                    }`}
                  >
                    <MicIcon size={15} />
                  </button>

                  {/* Send or Stop Button */}
                  {isRunning ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      title="Stop generating"
                      className="flex size-8 items-center justify-center rounded-full bg-critical text-white hover:opacity-90 transition cursor-pointer"
                    >
                      <StopSquareIcon size={13} />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!input.trim()}
                      title="Send message (Enter)"
                      className="flex size-8 items-center justify-center rounded-full bg-series text-white hover:opacity-90 disabled:bg-line disabled:text-muted transition cursor-pointer"
                    >
                      <SendArrowIcon size={15} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-1.5 flex items-center justify-between px-2 text-[10.5px] text-muted">
              <span>Agent can run commands on Contabo VPS and inspect repositories.</span>
              <span className="hidden sm:inline">Enter to send · Shift + Enter for new line</span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
