ALTER TABLE "audit_logs"
  ADD COLUMN "actor_role" TEXT,
  ADD COLUMN "outcome" TEXT NOT NULL DEFAULT 'SUCCESS',
  ADD COLUMN "error_code" TEXT,
  ADD COLUMN "user_agent" TEXT;

UPDATE "audit_logs"
SET
  "outcome" = 'FAILURE',
  "error_code" = COALESCE("new_values" ->> 'errorCode', 'OPERATION_FAILED')
WHERE
  "new_values" ->> 'outcome' = 'FAILED'
  OR "action" ~ '(^|_)FAILED$';

CREATE INDEX "audit_logs_outcome_created_at_idx"
  ON "audit_logs"("outcome", "created_at");
CREATE INDEX "audit_logs_action_created_at_idx"
  ON "audit_logs"("action", "created_at");
CREATE INDEX "audit_logs_entity_type_created_at_idx"
  ON "audit_logs"("entity_type", "created_at");
