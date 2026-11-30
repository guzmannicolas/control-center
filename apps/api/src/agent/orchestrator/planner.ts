import { complete, type CompleteInput } from './llm.js';
import { extractJson, validatePlan, MAX_PLAN_TASKS, type Plan } from './plan.js';

type Base = Omit<CompleteInput, 'system' | 'prompt' | 'json' | 'caller'>;

const PLANNER_SYSTEM = `You are the planner of an autonomous DevOps/full-stack agent system running on Nicolas Guzman's Linux VPS.
Split the user's goal into small, atomic tasks that weaker models can execute independently with these tools:
read_file, list_files, write_file, edit_file, run_command, get_observability_status, get_knowledge_context, get_vps_security_audit, get_crm_leads_summary.

Rules:
- Return ONLY a JSON object: {"summary": string, "tasks": [{"id": string, "title": string, "instruction": string, "dependsOn": string[], "files": string[], "allowWrite": boolean}]}.
- At most ${MAX_PLAN_TASKS} tasks. Prefer fewer. Each task must be completable in a handful of tool calls.
- "instruction" must be self-contained: name exact paths, commands and the expected output. Workers do NOT see the conversation.
- "dependsOn" lists ids of tasks whose results this task needs. No cycles.
- "files" lists the files a task will modify, so tasks touching the same file are never run in parallel.
- "allowWrite" is true ONLY for tasks that must edit files or run mutating commands. Default false.
- Ids are short (t1, t2, ...).`;

/** Asks the heavy model for a validated task graph (one corrective retry on invalid output). */
export async function planRun(base: Base, goal: string, repo: string): Promise<Plan> {
  const context = repo === '__general__' ? 'General context (whole VPS, repos under /home/adminnico/repositories).' : `Repository: ${repo}`;
  let prompt = `${context}\n\nGOAL:\n${goal}`;
  let lastError = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await complete({
      ...base,
      system: PLANNER_SYSTEM,
      prompt: lastError ? `${prompt}\n\nYour previous answer was invalid: ${lastError}\nReturn corrected JSON only.` : prompt,
      json: true,
      caller: 'orchestrator-planner',
    });
    try {
      return validatePlan(extractJson(text));
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(`Planner produced an invalid plan: ${lastError}`);
}

export interface TaskOutcome {
  key: string;
  title: string;
  status: string;
  result: string | null;
  error: string | null;
}

const clip = (s: string | null, n: number) => (s && s.length > n ? `${s.slice(0, n)}\n...[truncated]` : (s ?? ''));

/** Heavy model reviews the worker results and writes the final answer. */
export async function synthesizeRun(base: Base, goal: string, tasks: TaskOutcome[]): Promise<string> {
  const body = tasks
    .map((t) => `### ${t.key} - ${t.title} [${t.status}]\n${t.status === 'done' ? clip(t.result, 3000) : `FAILED: ${clip(t.error, 500)}`}`)
    .join('\n\n');
  return complete({
    ...base,
    system:
      "You consolidate the results of sub-tasks executed by worker agents into one final answer for the user. Be accurate, concise and structured. Reply in the user's language (Spanish by default). Mention failed or skipped tasks and what remains undone. Never invent results that are not in the task outputs.",
    prompt: `GOAL:\n${goal}\n\nTASK RESULTS:\n${body}`,
    caller: 'orchestrator-synthesizer',
  });
}
