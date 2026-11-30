-- CreateTable
CREATE TABLE "agent_runs" (
    "id" UUID NOT NULL,
    "goal" TEXT NOT NULL,
    "repo" TEXT NOT NULL DEFAULT '__general__',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "planner_provider" TEXT NOT NULL DEFAULT 'gemini',
    "planner_model" TEXT NOT NULL,
    "use_free_models" BOOLEAN NOT NULL DEFAULT false,
    "allow_free_for_private" BOOLEAN NOT NULL DEFAULT false,
    "budget_tokens" INTEGER NOT NULL DEFAULT 300000,
    "budget_ms" INTEGER NOT NULL DEFAULT 1800000,
    "summary" TEXT,
    "result" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tasks" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instruction" TEXT NOT NULL,
    "depends_on" TEXT[],
    "files" TEXT[],
    "allow_write" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "provider" TEXT,
    "model" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "result" TEXT,
    "error" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "agent_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_runs_created_at_idx" ON "agent_runs"("created_at" DESC);

-- CreateIndex
CREATE INDEX "agent_runs_status_idx" ON "agent_runs"("status");

-- CreateIndex
CREATE INDEX "agent_tasks_run_id_idx" ON "agent_tasks"("run_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_tasks_run_id_key_key" ON "agent_tasks"("run_id", "key");

-- AddForeignKey
ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "agent_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
