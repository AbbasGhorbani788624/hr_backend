-- Evaluation 360 phase 4: self-assessment snapshot + responses

CREATE TYPE "EvaluationSelfAssessmentStatus" AS ENUM (
  'DRAFT',
  'SUBMITTED'
);

CREATE TABLE "evaluation_self_assessments" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "form_snapshot_id" UUID NOT NULL,
  "ai_run_id" UUID,
  "status" "EvaluationSelfAssessmentStatus" NOT NULL DEFAULT 'DRAFT',
  "responses" JSONB NOT NULL DEFAULT '{}',
  "submitted_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_self_assessments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_self_assessments_id_company_id_key"
  ON "evaluation_self_assessments"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_self_assessments_assignment_company_key"
  ON "evaluation_self_assessments"("assignment_id", "company_id");

CREATE UNIQUE INDEX "evaluation_self_assessments_form_snapshot_company_key"
  ON "evaluation_self_assessments"("form_snapshot_id", "company_id");

ALTER TABLE "evaluation_self_assessments"
  ADD CONSTRAINT "evaluation_self_assessments_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_self_assessments"
  ADD CONSTRAINT "evaluation_self_assessments_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_self_assessments"
  ADD CONSTRAINT "evaluation_self_assessments_form_snapshot_id_company_id_fkey"
  FOREIGN KEY ("form_snapshot_id", "company_id")
  REFERENCES "evaluation_form_snapshots"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_self_assessments"
  ADD CONSTRAINT "evaluation_self_assessments_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id")
  REFERENCES "evaluation_ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;