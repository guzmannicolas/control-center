import type { ChatMessage } from './types.ts';
import { AgentIcon, CheckIcon, ClipboardIcon } from '../../components/Icons.tsx';
import { MarkdownMessage } from './AgentMarkdown.tsx';
import { RunProgress } from './RunProgress.tsx';

interface AgentMessageItemProps {
  message: ChatMessage;
  isActivityOpen: boolean;
  expandedTools: Record<string, boolean>;
  isCopied: boolean;
  onToggleActivity: () => void;
  onToggleTool: (toolKey: string) => void;
  onCopy: (text: string) => void;
  apiBase: string;
  onRunFinished: (text: string, status: 'done' | 'error') => void;
}

export function AgentMessageItem({
  message: m,
  isActivityOpen,
  expandedTools,
  isCopied,
  onToggleActivity,
  onToggleTool,
  onCopy,
  apiBase,
  onRunFinished,
}: AgentMessageItemProps) {
  if (m.role === 'user') {
    return (
      <div className="group flex flex-col items-end gap-1.5">
        <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-ink shadow-2xs whitespace-pre-wrap leading-relaxed">
          {m.text}
        </div>
        <div className="flex items-center gap-2 px-1 text-[10.5px] text-muted opacity-0 group-hover:opacity-100 transition">
          <span className="font-mono">{m.contextLabel}</span>
          <button
            type="button"
            onClick={() => onCopy(m.text)}
            className="flex items-center gap-1 hover:text-ink cursor-pointer"
          >
            {isCopied ? (
              <>
                <CheckIcon size={11} className="text-good" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <ClipboardIcon size={11} />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  const toolCalls = m.events.filter((e) => e.type === 'tool_call');
  const toolResults = m.events.filter((e) => e.type === 'tool_result');
  const thoughts = m.events.filter((e) => e.type === 'thought');
  const hasActivity = thoughts.length > 0 || toolCalls.length > 0;

  return (
    <div className="group flex items-start gap-3.5">
      {/* Agent Avatar */}
      <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-series shadow-2xs">
        <AgentIcon />
      </div>

      {/* Assistant Content Column */}
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-ink">Control Center Agent</span>
          <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
            {m.contextLabel}
          </span>
        </div>

        {m.runId && <RunProgress runId={m.runId} apiBase={apiBase} onFinished={onRunFinished} />}

        {/* Collapsible Reasoning & Tool Calls Block */}
        {hasActivity && (
          <div className="overflow-hidden rounded-xl border border-line bg-surface/60">
            <button
              type="button"
              onClick={onToggleActivity}
              className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs font-medium text-ink-2 hover:bg-surface hover:text-ink transition cursor-pointer"
            >
              <div className="flex items-center gap-2">
                {m.status === 'streaming' ? (
                  <span className="size-2 rounded-full bg-series animate-ping" />
                ) : (
                  <CheckIcon size={13} className="text-good" />
                )}
                <span>
                  {m.status === 'streaming'
                    ? `Executing agent steps (${toolCalls.length} tool call${toolCalls.length === 1 ? '' : 's'})...`
                    : `Completed ${toolCalls.length} tool execution${toolCalls.length === 1 ? '' : 's'}${thoughts.length > 0 ? ` and ${thoughts.length} reasoning step${thoughts.length === 1 ? '' : 's'}` : ''}`}
                </span>
              </div>
              <span className="text-[11px] font-mono text-muted">
                {isActivityOpen ? 'Hide steps' : 'Show steps'}
              </span>
            </button>

            {isActivityOpen && (
              <div className="border-t border-line bg-page/50 p-3 space-y-2.5">
                {/* Thoughts */}
                {thoughts.length > 0 && (
                  <div className="space-y-1.5 border-l-2 border-series/40 pl-3 text-xs text-muted">
                    {thoughts.map((t, idx) => (
                      <div key={idx} className="whitespace-pre-wrap leading-relaxed">
                        {t.content}
                      </div>
                    ))}
                  </div>
                )}

                {/* Tool Calls */}
                {toolCalls.length > 0 && (
                  <div className="space-y-1.5">
                    {toolCalls.map((tc, idx) => {
                      const key = `${m.id}-tool-${idx}`;
                      const isExpanded = !!expandedTools[key];
                      const matchingResult = toolResults[idx];
                      const argSummary =
                        tc.toolName === 'run_command'
                          ? String(tc.toolArgs?.command ?? '')
                          : String(tc.toolArgs?.path ?? JSON.stringify(tc.toolArgs ?? {}));

                      return (
                        <div
                          key={key}
                          className="overflow-hidden rounded-lg border border-line bg-surface font-mono text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => onToggleTool(key)}
                            className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-page/60 transition cursor-pointer"
                          >
                            <div className="flex items-center gap-2 truncate pr-3">
                              <span className="rounded bg-series/15 px-1.5 py-0.5 text-[10px] font-semibold text-series">
                                {tc.toolName}
                              </span>
                              <span className="truncate text-ink-2">{argSummary}</span>
                            </div>
                            <span className="shrink-0 text-[10px] text-muted">
                              {matchingResult
                                ? isExpanded
                                  ? 'Hide output'
                                  : 'View output'
                                : 'Running...'}
                            </span>
                          </button>

                          {isExpanded && matchingResult && (
                            <pre className="max-h-64 overflow-x-auto border-t border-line bg-[#0d0d0d] p-3 text-[11px] text-neutral-300 whitespace-pre-wrap leading-relaxed">
                              {matchingResult.toolOutput}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Final Markdown Response or Error */}
        {m.text && (
          <div
            className={
              m.status === 'error'
                ? 'rounded-xl border border-critical/40 bg-critical/10 p-3.5 text-xs font-medium text-critical whitespace-pre-wrap'
                : ''
            }
          >
            {m.status === 'error' ? m.text : <MarkdownMessage content={m.text} />}
          </div>
        )}

        {/* Streaming Pulse Indicator when no text yet */}
        {m.status === 'streaming' && !m.text && !m.runId && (
          <div className="flex items-center gap-2 py-1 text-xs text-muted">
            <span className="inline-block size-2 animate-ping rounded-full bg-series" />
            <span>Generating response...</span>
          </div>
        )}

        {/* Message Footer Actions */}
        {m.status !== 'streaming' && m.text && (
          <div className="flex items-center gap-3 pt-1 text-[11px] text-muted">
            <button
              type="button"
              onClick={() => onCopy(m.text)}
              className="flex items-center gap-1 hover:text-ink transition cursor-pointer"
            >
              {isCopied ? (
                <>
                  <CheckIcon size={13} className="text-good" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <ClipboardIcon size={13} />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
