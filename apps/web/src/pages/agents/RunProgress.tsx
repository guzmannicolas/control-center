import { useEffect, useRef, useState } from 'react';
import { CheckIcon } from '../../components/Icons.tsx';

interface RunTask {
  key: string;
  title: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
  provider: string | null;
  model: string | null;
  attempts: number;
  result: string | null;
  error: string | null;
  dependsOn: string[];
}

interface RunView {
  id: string;
  status: string;
  summary: string | null;
  result: string | null;
  error: string | null;
  useFreeModels: boolean;
  plannerModel: string;
  budgetTokens: number;
  tasks: RunTask[];
}

const TERMINAL = ['done', 'failed', 'cancelled'];

const STATUS_LABEL: Record<string, string> = {
  queued: 'Queued',
  planning: 'Planning',
  running: 'Running',
  synthesizing: 'Synthesizing',
  paused: 'Paused',
  done: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

function Dot({ status }: { status: string }) {
  if (status === 'done') return <CheckIcon size={12} className="text-good" />;
  const color =
    status === 'running' ? 'bg-series animate-ping' : status === 'failed' ? 'bg-critical' : 'bg-line';
  return <span className={`inline-block size-2 rounded-full ${color}`} />;
}

interface RunProgressProps {
  runId: string;
  apiBase: string;
  onFinished: (text: string, status: 'done' | 'error') => void;
}

export function RunProgress({ runId, apiBase, onFinished }: RunProgressProps) {
  const [run, setRun] = useState<RunView | null>(null);
  const [tokens, setTokens] = useState(0);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const finishedRef = useRef(false);

  async function load() {
    try {
      const res = await fetch(`${apiBase}/api/agent/runs/${runId}`, { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as { run: RunView; usedTokens: number };
      setRun(data.run);
      setTokens(data.usedTokens);
      if (TERMINAL.includes(data.run.status) && !finishedRef.current) {
        finishedRef.current = true;
        const ok = data.run.status === 'done';
        onFinished(ok ? (data.run.result ?? '') : (data.run.error ?? `Run ${data.run.status}`), ok ? 'done' : 'error');
      }
    } catch {
      // transient network error: next poll retries
    }
  }

  useEffect(() => {
    finishedRef.current = false;
    void load();
    const timer = setInterval(() => {
      if (!finishedRef.current) void load();
    }, 2500);
    return () => clearInterval(timer);
  }, [runId]);

  async function action(name: 'pause' | 'resume' | 'cancel') {
    setBusy(true);
    try {
      await fetch(`${apiBase}/api/agent/runs/${runId}/${name}`, { method: 'POST', credentials: 'include' });
      finishedRef.current = false;
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!run) {
    return <div className="text-xs text-muted">Loading run...</div>;
  }

  const done = run.tasks.filter((t) => t.status === 'done').length;
  const active = !TERMINAL.includes(run.status);
  const btn =
    'rounded-lg border border-line bg-page px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:text-ink hover:border-series/40 disabled:opacity-40 transition cursor-pointer';

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface/60 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2 font-medium text-ink">
          <Dot status={active && run.status !== 'paused' ? 'running' : run.status === 'failed' ? 'failed' : run.status === 'done' ? 'done' : 'pending'} />
          <span>{STATUS_LABEL[run.status] ?? run.status}</span>
          <span className="font-mono text-[10.5px] text-muted">
            {done}/{run.tasks.length} tasks · {tokens.toLocaleString()} / {run.budgetTokens.toLocaleString()} tokens
          </span>
          {run.useFreeModels && (
            <span className="rounded-md border border-line bg-page px-1.5 py-0.5 font-mono text-[10px] text-muted">free workers</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {['queued', 'planning', 'running'].includes(run.status) && (
            <button type="button" className={btn} disabled={busy} onClick={() => void action('pause')}>Pause</button>
          )}
          {['paused', 'failed'].includes(run.status) && (
            <button type="button" className={btn} disabled={busy} onClick={() => void action('resume')}>
              {run.status === 'failed' ? 'Retry failed' : 'Resume'}
            </button>
          )}
          {active && (
            <button type="button" className={btn} disabled={busy} onClick={() => void action('cancel')}>Cancel</button>
          )}
        </div>
      </div>

      {run.summary && <div className="border-t border-line px-3.5 py-2 text-muted leading-relaxed">{run.summary}</div>}
      {run.error && active === false ? null : run.error && (
        <div className="border-t border-line px-3.5 py-2 text-muted">{run.error}</div>
      )}

      {run.tasks.length > 0 && (
        <ul className="border-t border-line bg-page/50 divide-y divide-line">
          {run.tasks.map((t) => (
            <li key={t.key}>
              <button
                type="button"
                onClick={() => setOpen((p) => ({ ...p, [t.key]: !p[t.key] }))}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left hover:bg-surface transition cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Dot status={t.status} />
                  <span className="font-mono text-[10.5px] text-muted">{t.key}</span>
                  <span className="truncate text-ink-2">{t.title}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-muted">
                  {t.model ? t.model.split('/').pop() : t.status}
                  {t.attempts > 1 ? ` · x${t.attempts}` : ''}
                </span>
              </button>
              {open[t.key] && (t.result || t.error) && (
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap border-t border-line bg-[#0d0d0d] p-3 font-mono text-[11px] leading-relaxed text-neutral-300">
                  {t.error ?? t.result}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
