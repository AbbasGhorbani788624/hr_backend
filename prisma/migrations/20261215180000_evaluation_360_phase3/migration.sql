-- Evaluation 360 phase 3: cycle goals, revisions, AI runs, agreement fields

CREATE TYPE "EvaluationGoalStatus" AS ENUM (
  'DRAFT',
  'PENDING_AGREEMENT',
  'LOCKED'
);

CREATE TYPE "EvaluationGoalRevisionSource" AS ENUM (
  'AI_SUGGESTION',
  'EVALUATOR_EDIT'
);

CREATE TYPE "EvaluationAiRunKind" AS ENUM (
  'GOAL_SUGGESTION',
  'SELF_ASSESSMENT_FORM'
);

CREATE TYPE "EvaluationAiRunStatus" AS ENUM (
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'FAILED'
);

ALTER TABLE "evaluation_assignments"
  ADD COLUMN IF NOT EXISTS "goals_submitted_for_agreement_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "evaluatee_goals_approved_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "evaluator_goals_approved_at" TIMESTAMP(3);

CREATE TABLE "evaluation_ai_runs" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "kind" "EvaluationAiRunKind" NOT NULL,
  "status" "EvaluationAiRunStatus" NOT NULL DEFAULT 'PENDING',
  "input_snapshot" JSONB NOT NULL,
  "output" JSONB,
  "model" TEXT,
  "prompt_version" TEXT,
  "error" TEXT,
  "requested_by" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_ai_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_goals" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "sort_order" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "success_criteria" TEXT NOT NULL,
  "rating_scale" JSONB NOT NULL,
  "status" "EvaluationGoalStatus" NOT NULL DEFAULT 'DRAFT',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_goals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_goal_revisions" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "goal_id" UUID NOT NULL,
  "revision_no" INTEGER NOT NULL,
  "source" "EvaluationGoalRevisionSource" NOT NULL,
  "ai_run_id" UUID,
  "snapshot" JSONB NOT NULL,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "evaluation_goal_revisions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_ai_runs_id_company_id_key"
  ON "evaluation_ai_runs"("id", "company_id");

CREATE INDEX "evaluation_ai_runs_company_assignment_kind_idx"
  ON "evaluation_ai_runs"("company_id", "assignment_id", "kind");

CREATE UNIQUE INDEX "evaluation_goals_id_company_id_key"
  ON "evaluation_goals"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_goals_company_assignment_sort_key"
  ON "evaluation_goals"("company_id", "assignment_id", "sort_order");

CREATE INDEX "evaluation_goals_company_assignment_status_idx"
  ON "evaluation_goals"("company_id", "assignment_id", "status");

CREATE UNIQUE INDEX "evaluation_goal_revisions_id_company_id_key"
  ON "evaluation_goal_revisions"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_goal_revisions_company_goal_revision_key"
  ON "evaluation_goal_revisions"("company_id", "goal_id", "revision_no");

CREATE INDEX "evaluation_goal_revisions_company_goal_idx"
  ON "evaluation_goal_revisions"("company_id", "goal_id");

ALTER TABLE "evaluation_ai_runs"
  ADD CONSTRAINT "evaluation_ai_runs_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_ai_runs"
  ADD CONSTRAINT "evaluation_ai_runs_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_ai_runs"
  ADD CONSTRAINT "evaluation_ai_runs_requested_by_fkey"
  FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_goals"
  ADD CONSTRAINT "evaluation_goals_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_goals"
  ADD CONSTRAINT "evaluation_goals_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_goal_revisions"
  ADD CONSTRAINT "evaluation_goal_revisions_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_goal_revisions"
  ADD CONSTRAINT "evaluation_goal_revisions_goal_id_company_id_fkey"
  FOREIGN KEY ("goal_id", "company_id")
  REFERENCES "evaluation_goals"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_goal_revisions"
  ADD CONSTRAINT "evaluation_goal_revisions_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id")
  REFERENCES "evaluation_ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_goal_revisions"
  ADD CONSTRAINT "evaluation_goal_revisions_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;