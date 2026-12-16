-- Evaluation 360 phase 6: final form responses + FINAL_FORM_GENERATION AI kind

ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'FINAL_FORM_GENERATION';

CREATE TYPE "EvaluationFormResponseStatus" AS ENUM (
  'DRAFT',
  'SUBMITTED'
);

CREATE TABLE "evaluation_form_responses" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "form_snapshot_id" UUID NOT NULL,
  "ai_run_id" UUID,
  "status" "EvaluationFormResponseStatus" NOT NULL DEFAULT 'DRAFT',
  "responses" JSONB NOT NULL DEFAULT '{}',
  "submitted_at" TIMESTAMP(3),
  "submitted_by_employee_id" UUID,
  "submitted_by_external_contact_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_form_responses_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_form_responses_id_company_id_key"
  ON "evaluation_form_responses"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_form_responses_assignment_company_key"
  ON "evaluation_form_responses"("assignment_id", "company_id");

CREATE UNIQUE INDEX "evaluation_form_responses_form_snapshot_company_key"
  ON "evaluation_form_responses"("form_snapshot_id", "company_id");

ALTER TABLE "evaluation_form_responses"
  ADD CONSTRAINT "evaluation_form_responses_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_form_responses"
  ADD CONSTRAINT "evaluation_form_responses_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_form_responses"
  ADD CONSTRAINT "evaluation_form_responses_form_snapshot_id_company_id_fkey"
  FOREIGN KEY ("form_snapshot_id", "company_id")
  REFERENCES "evaluation_form_snapshots"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_form_responses"
  ADD CONSTRAINT "evaluation_form_responses_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id")
  REFERENCES "evaluation_ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_form_responses"
  ADD CONSTRAINT "evaluation_form_response_submitter_check"
  CHECK (
    "status" <> 'SUBMITTED'
    OR (
      (
        "submitted_by_employee_id" IS NOT NULL
        AND "submitted_by_external_contact_id" IS NULL
      )
      OR (
        "submitted_by_employee_id" IS NULL
        AND "submitted_by_external_contact_id" IS NOT NULL
      )
    )
  );