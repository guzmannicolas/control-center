import { useState, useMemo } from 'react';
import type { ChatSession } from './types.ts';
import { GENERAL_CONTEXT } from './constants.ts';
import {
  EditIcon,
  GearIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from '../../components/Icons.tsx';
import { SidebarToggleIcon } from './icons.tsx';

interface AgentSidebarProps {
  sessions: ChatSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession: (id: string, e: React.MouseEvent) => void;
  onRenameSession: (id: string, title: string) => void;
  onCloseSidebar: () => void;
  onOpenSettings: () => void;
  provider: 'gemini' | 'openrouter';
  model: string;
  modelName: string;
}

export function AgentSidebar({
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  onRenameSession,
  onCloseSidebar,
  onOpenSettings,
  provider,
  model,
  modelName,
}: AgentSidebarProps) {
  const [sessionSearch, setSessionSearch] = useState<string>('');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>('');

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.repo.toLowerCase().includes(q) ||
        s.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [sessions, sessionSearch]);

  const groupedSessions = useMemo(() => {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const sevenDays = 7 * oneDay;

    const today: ChatSession[] = [];
    const week: ChatSession[] = [];
    const older: ChatSession[] = [];

    for (const s of filteredSessions) {
      const updatedTime = new Date(s.updatedAt).getTime();
      const diff = now - updatedTime;
      if (diff < oneDay) {
        today.push(s);
      } else if (diff < sevenDays) {
        week.push(s);
      } else {
        older.push(s);
      }
    }

    return [
      { label: 'Today', items: today },
      { label: 'Previous 7 Days', items: week },
      { label: 'Older', items: older },
    ].filter((g) => g.items.length > 0);
  }, [filteredSessions]);

  const handleFinishRename = (id: string) => {
    if (editingTitle.trim()) {
      onRenameSession(id, editingTitle.trim());
    }
    setEditingSessionId(null);
  };

  return (
    <div className="flex h-full flex-col bg-surface/50 text-ink select-none">
      {/* Sidebar Header: New Chat + Collapse */}
      <div className="flex items-center gap-2 p-3 border-b border-line">
        <button
          type="button"
          onClick={onNewChat}
          className="flex flex-1 items-center gap-2 rounded-xl border border-line bg-page px-3 py-2 text-xs font-semibold text-ink shadow-2xs hover:border-series/50 hover:bg-surface transition cursor-pointer"
        >
          <PlusIcon size={15} className="text-series" />
          <span>New chat</span>
        </button>
        <button
          type="button"
          onClick={onCloseSidebar}
          title="Hide sidebar"
          className="flex size-8 items-center justify-center rounded-xl border border-line bg-page text-muted hover:text-ink transition cursor-pointer"
        >
          <SidebarToggleIcon size={15} />
        </button>
      </div>

      {/* Filter Conversations */}
      <div className="px-3 pt-2.5 pb-1">
        <div className="relative flex items-center">
          <SearchIcon size={13} className="absolute left-2.5 text-muted pointer-events-none" />
          <input
            type="text"
            value={sessionSearch}
            onChange={(e) => setSessionSearch(e.target.value)}
            placeholder="Search chats..."
            className="w-full rounded-lg border border-line bg-page/80 pl-8 pr-3 py-1.5 text-xs text-ink placeholder:text-muted focus:border-series focus:outline-none"
          />
        </div>
      </div>

      {/* Conversations List */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
        {groupedSessions.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-muted">
            {sessionSearch ? 'No matching chats found.' : 'No saved conversations yet.'}
          </div>
        ) : (
          groupedSessions.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((s) => {
                  const isActive = s.id === activeSessionId;
                  const isEditing = editingSessionId === s.id;
                  const repoBadge = s.repo === GENERAL_CONTEXT ? 'VPS' : s.repo;

                  return (
                    <li key={s.id}>
                      {isEditing ? (
                        <div className="flex items-center gap-1 px-2 py-1">
                          <input
                            type="text"
                            autoFocus
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleFinishRename(s.id);
                              if (e.key === 'Escape') setEditingSessionId(null);
                            }}
                            onBlur={() => handleFinishRename(s.id)}
                            className="w-full rounded-md border border-series bg-page px-2 py-1 text-xs text-ink focus:outline-none"
                          />
                        </div>
                      ) : (
                        <div
                          onClick={() => onSelectSession(s.id)}
                          className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition cursor-pointer ${
                            isActive
                              ? 'bg-page font-semibold text-ink shadow-2xs ring-1 ring-line'
                              : 'text-ink-2 hover:bg-page/60 hover:text-ink'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate leading-snug">{s.title}</div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted font-normal">
                              <span className="truncate max-w-[110px] font-mono">{repoBadge}</span>
                              <span>·</span>
                              <span>{s.messages.length} msg</span>
                            </div>
                          </div>

                          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              title="Rename chat"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingSessionId(s.id);
                                setEditingTitle(s.title);
                              }}
                              className="rounded-md p-1 text-muted hover:bg-surface hover:text-ink"
                            >
                              <EditIcon size={12} />
                            </button>
                            <button
                              type="button"
                              title="Delete chat"
                              onClick={(e) => onDeleteSession(s.id, e)}
                              className="rounded-md p-1 text-muted hover:bg-surface hover:text-critical"
                            >
                              <TrashIcon size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>

      {/* Bottom Provider Card */}
      <div className="border-t border-line p-3 bg-page/40">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex w-full items-center justify-between rounded-xl border border-line bg-page px-3 py-2 text-left text-xs hover:border-series/40 transition cursor-pointer"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-semibold text-ink">
              <span className="size-2 rounded-full bg-good" />
              <span>{provider === 'openrouter' ? 'OpenRouter API' : 'Google Gemini'}</span>
            </div>
            <div className="text-[10.5px] text-muted truncate mt-0.5">
              {modelName || model}
            </div>
          </div>
          <GearIcon size={15} className="text-muted shrink-0" />
        </button>
      </div>
    </div>
  );
}
