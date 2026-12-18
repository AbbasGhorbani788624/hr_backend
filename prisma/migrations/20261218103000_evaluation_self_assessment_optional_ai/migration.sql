-- Optional AI self-assessment: ANALYZED status, analysis fields, assignment-scoped conversations.

ALTER TYPE "EvaluationSelfAssessmentStatus" ADD VALUE IF NOT EXISTS 'ANALYZED';

ALTER TYPE "EvaluationAiRunKind" ADD VALUE IF NOT EXISTS 'SELF_ASSESSMENT_ANALYSIS';

CREATE TYPE "AiStudioConversationPurpose" AS ENUM (
  'EVALUATION_SELF_ASSESSMENT_EVALUATEE'
);

ALTER TABLE "ai_studio_conversations"
  ADD COLUMN IF NOT EXISTS "company_id" UUID,
  ADD COLUMN IF NOT EXISTS "evaluation_assignment_id" UUID,
  ADD COLUMN IF NOT EXISTS "purpose" "AiStudioConversationPurpose";

ALTER TABLE "evaluation_self_assessments"
  ADD COLUMN IF NOT EXISTS "conversation_id" UUID,
  ADD COLUMN IF NOT EXISTS "submitted_responses_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "analysis_output" JSONB,
  ADD COLUMN IF NOT EXISTS "analysis_error" TEXT,
  ADD COLUMN IF NOT EXISTS "analysis_ai_run_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "ai_studio_conversations_user_assignment_purpose_key"
  ON "ai_studio_conversations" ("user_id", "company_id", "evaluation_assignment_id", "purpose")
  WHERE "evaluation_assignment_id" IS NOT NULL AND "purpose" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "ai_studio_conversations_assignment_idx"
  ON "ai_studio_conversations" ("company_id", "evaluation_assignment_id");

CREATE UNIQUE INDEX IF NOT EXISTS "evaluation_self_assessments_analysis_ai_run_key"
  ON "evaluation_self_assessments" ("analysis_ai_run_id")
  WHERE "analysis_ai_run_id" IS NOT NULL;