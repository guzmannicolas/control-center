import { z } from 'zod';

export const MAX_PLAN_TASKS = 20;

export const PlanTaskSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,24}$/),
  title: z.string().min(1).max(120),
  instruction: z.string().min(1).max(6000),
  dependsOn: z.array(z.string()).default([]),
  files: z.array(z.string()).default([]),
  allowWrite: z.boolean().default(false),
});

export const PlanSchema = z.object({
  summary: z.string().max(1000).default(''),
  tasks: z.array(PlanTaskSchema).min(1).max(MAX_PLAN_TASKS),
});

export type Plan = z.infer<typeof PlanSchema>;
export type PlanTask = z.infer<typeof PlanTaskSchema>;

/** Extracts the first JSON object found in a model response (models often wrap it in prose or fences). */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('No JSON object found in model output');
  return JSON.parse(text.slice(start, end + 1));
}

/** Validates the plan shape and its dependency graph (unique ids, known deps, no cycles). */
export function validatePlan(raw: unknown): Plan {
  const plan = PlanSchema.parse(raw);
  const ids = new Set<string>();
  for (const t of plan.tasks) {
    if (ids.has(t.id)) throw new Error(`Duplicate task id: ${t.id}`);
    ids.add(t.id);
  }
  for (const t of plan.tasks) {
    for (const dep of t.dependsOn) {
      if (!ids.has(dep)) throw new Error(`Task ${t.id} depends on unknown task ${dep}`);
      if (dep === t.id) throw new Error(`Task ${t.id} depends on itself`);
    }
  }
  // Kahn's algorithm: if not every node can be removed, there is a cycle.
  const indegree = new Map(plan.tasks.map((t) => [t.id, t.dependsOn.length]));
  const queue = plan.tasks.filter((t) => t.dependsOn.length === 0).map((t) => t.id);
  let visited = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    visited++;
    for (const t of plan.tasks) {
      if (t.dependsOn.includes(id)) {
        const left = (indegree.get(t.id) ?? 0) - 1;
        indegree.set(t.id, left);
        if (left === 0) queue.push(t.id);
      }
    }
  }
  if (visited !== plan.tasks.length) throw new Error('Plan has a dependency cycle');
  return plan;
}
