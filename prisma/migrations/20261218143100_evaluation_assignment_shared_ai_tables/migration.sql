-- Phase 2: tables, backfill purpose, indexes (uses EVALUATION_ASSIGNMENT_SHARED_AI).

CREATE TYPE "EvaluationAssignmentAiMessageRole" AS ENUM ('EVALUATEE', 'EVALUATOR', 'AI');

CREATE TABLE "evaluation_assignment_ai_messages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_user_id" UUID,
    "sender_role" "EvaluationAssignmentAiMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "response_blocks" JSONB,
    "human_message_id" UUID,
    "evaluation_ai_run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_assignment_ai_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evaluation_assignment_ai_messages_conversation_id_created_at_idx"
ON "evaluation_assignment_ai_messages"("conversation_id", "created_at");

CREATE INDEX "evaluation_assignment_ai_messages_assignment_id_company_id_cre_idx"
ON "evaluation_assignment_ai_messages"("assignment_id", "company_id", "created_at");

ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_assignment_id_company_id_fkey"
FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_conversation_id_fkey"
FOREIGN KEY ("conversation_id") REFERENCES "ai_studio_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_sender_user_id_fkey"
FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_human_message_id_fkey"
FOREIGN KEY ("human_message_id") REFERENCES "evaluation_assignment_ai_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "ai_studio_conversations"
SET "purpose" = 'EVALUATION_ASSIGNMENT_SHARED_AI'
WHERE "purpose" = 'EVALUATION_SELF_ASSESSMENT_EVALUATEE'
  AND "evaluation_assignment_id" IS NOT NULL
  AND "company_id" IS NOT NULL;

CREATE UNIQUE INDEX "ai_studio_conversations_company_assignment_purpose_key"
ON "ai_studio_conversations"("company_id", "evaluation_assignment_id", "purpose")
WHERE "company_id" IS NOT NULL
  AND "evaluation_assignment_id" IS NOT NULL
  AND "purpose" IS NOT NULL;