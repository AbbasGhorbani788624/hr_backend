-- Evaluation 360 phase 8: AI analysis agents & published results

ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'FAIRNESS_REVIEW';
ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'COMPLETENESS_REVIEW';
ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'REALISM_REVIEW';
ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'SYNTHESIS_REPORT';

ALTER TABLE "evaluation_ai_runs" ADD COLUMN "idempotency_key" TEXT;

CREATE UNIQUE INDEX "evaluation_ai_runs_idempotency_key"
  ON "evaluation_ai_runs" ("company_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

CREATE TYPE "EvaluationResultStatus" AS ENUM (
  'DRAFT',
  'PUBLISHED'
);

CREATE TABLE "evaluation_agent_reports" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "ai_run_id" UUID NOT NULL,
  "agent_kind" "EvaluationAiRunKind" NOT NULL,
  "report" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "evaluation_agent_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_agent_reports_id_company_id_key"
  ON "evaluation_agent_reports"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_agent_reports_ai_run_company_key"
  ON "evaluation_agent_reports"("ai_run_id", "company_id");

CREATE INDEX "evaluation_agent_reports_company_assignment_kind_idx"
  ON "evaluation_agent_reports"("company_id", "assignment_id", "agent_kind");

CREATE TABLE "evaluation_results" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "status" "EvaluationResultStatus" NOT NULL DEFAULT 'DRAFT',
  "draft_snapshot" JSONB,
  "published_snapshot" JSONB,
  "synthesis_ai_run_id" UUID,
  "published_at" TIMESTAMP(3),
  "published_by" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_results_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_results_id_company_id_key"
  ON "evaluation_results"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_results_assignment_company_key"
  ON "evaluation_results"("assignment_id", "company_id");

ALTER TABLE "evaluation_agent_reports"
  ADD CONSTRAINT "evaluation_agent_reports_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_agent_reports"
  ADD CONSTRAINT "evaluation_agent_reports_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_agent_reports"
  ADD CONSTRAINT "evaluation_agent_reports_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id")
  REFERENCES "evaluation_ai_runs"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_results"
  ADD CONSTRAINT "evaluation_results_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_results"
  ADD CONSTRAINT "evaluation_results_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_results"
  ADD CONSTRAINT "evaluation_results_synthesis_ai_run_id_company_id_fkey"
  FOREIGN KEY ("synthesis_ai_run_id", "company_id")
  REFERENCES "evaluation_ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_results"
  ADD CONSTRAINT "evaluation_results_published_by_fkey"
  FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;