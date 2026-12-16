-- Evaluation 360 phase 5: during interactions, evidence, AI formalization kind

ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'TEXT_FORMALIZATION';

CREATE TYPE "EvaluationInteractionParticipantRole" AS ENUM (
  'EVALUATOR',
  'EVALUATEE'
);

CREATE TYPE "EvaluationEvidenceSource" AS ENUM (
  'EVALUATOR',
  'EVALUATEE'
);

CREATE TYPE "EvaluationEvidenceCategory" AS ENUM (
  'ACTIVITY',
  'ACHIEVEMENT',
  'OBSERVATION',
  'OTHER'
);

CREATE TABLE "evaluation_interactions" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "participant_role" "EvaluationInteractionParticipantRole" NOT NULL,
  "author_employee_id" UUID NOT NULL,
  "raw_content" TEXT NOT NULL,
  "processed_content" TEXT NOT NULL,
  "published_content" TEXT NOT NULL,
  "ai_run_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "evaluation_interactions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_evidence" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "source" "EvaluationEvidenceSource" NOT NULL,
  "category" "EvaluationEvidenceCategory" NOT NULL DEFAULT 'OTHER',
  "title" TEXT NOT NULL,
  "description" TEXT,
  "file_id" UUID,
  "author_employee_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_evidence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_interactions_id_company_id_key"
  ON "evaluation_interactions"("id", "company_id");

CREATE INDEX "evaluation_interactions_company_assignment_created_idx"
  ON "evaluation_interactions"("company_id", "assignment_id", "created_at");

CREATE UNIQUE INDEX "evaluation_evidence_id_company_id_key"
  ON "evaluation_evidence"("id", "company_id");

CREATE INDEX "evaluation_evidence_company_assignment_created_idx"
  ON "evaluation_evidence"("company_id", "assignment_id", "created_at");

ALTER TABLE "evaluation_interactions"
  ADD CONSTRAINT "evaluation_interactions_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_interactions"
  ADD CONSTRAINT "evaluation_interactions_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_interactions"
  ADD CONSTRAINT "evaluation_interactions_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id")
  REFERENCES "evaluation_ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_evidence"
  ADD CONSTRAINT "evaluation_evidence_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_evidence"
  ADD CONSTRAINT "evaluation_evidence_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_evidence"
  ADD CONSTRAINT "evaluation_evidence_file_id_company_id_fkey"
  FOREIGN KEY ("file_id", "company_id")
  REFERENCES "files"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;