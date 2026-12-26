-- Self-assessment analysis: canonical chat message + delivery metadata
ALTER TABLE "evaluation_self_assessments"
  ADD COLUMN IF NOT EXISTS "analysis_chat_posted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "analysis_chat_post_error" TEXT;

ALTER TABLE "evaluation_assignment_ai_messages"
  ADD COLUMN IF NOT EXISTS "self_assessment_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "evaluation_assignment_ai_messages_self_assessment_id_company_id_key"
  ON "evaluation_assignment_ai_messages" ("self_assessment_id", "company_id")
  WHERE "self_assessment_id" IS NOT NULL;

ALTER TABLE "evaluation_assignment_ai_messages"
  ADD CONSTRAINT "evaluation_assignment_ai_messages_self_assessment_id_company_fkey"
  FOREIGN KEY ("self_assessment_id", "company_id")
  REFERENCES "evaluation_self_assessments" ("id", "company_id")
  ON DELETE SET NULL
  ON UPDATE RESTRICT;