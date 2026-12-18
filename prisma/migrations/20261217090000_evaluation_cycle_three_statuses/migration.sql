BEGIN;

CREATE TYPE "EvaluationCycleStatus_new" AS ENUM (
  'DRAFT',
  'ACTIVE',
  'COMPLETED'
);

UPDATE "evaluation_assignments" AS a
SET
  "status" = 'CLOSED',
  "close_reason" = 'ADMIN_CANCELLED',
  "close_reason_detail" = COALESCE(
    a."close_reason_detail",
    'Assignment closed because its evaluation cycle was cancelled before status normalization'
  ),
  "closed_at" = COALESCE(a."closed_at", c."cancelled_at", CURRENT_TIMESTAMP),
  "updated_at" = CURRENT_TIMESTAMP
FROM "evaluation_cycles" AS c
WHERE c."id" = a."cycle_id"
  AND c."company_id" = a."company_id"
  AND c."status" = 'CANCELLED'
  AND a."status" IN ('PENDING', 'ACTIVE');

UPDATE "evaluation_cycles" AS c
SET
  "status" = CASE
    WHEN c."activated_at" IS NOT NULL THEN 'ACTIVE'::"EvaluationCycleStatus"
    ELSE 'DRAFT'::"EvaluationCycleStatus"
  END,
  "completed_at" = NULL,
  "updated_at" = CURRENT_TIMESTAMP
WHERE c."status" = 'COMPLETED'
  AND EXISTS (
    SELECT 1
    FROM "evaluation_assignments" AS a
    WHERE a."cycle_id" = c."id"
      AND a."company_id" = c."company_id"
      AND a."status" NOT IN ('COMPLETED', 'CLOSED', 'CANCELLED')
  );

UPDATE "evaluation_cycles"
SET
  "status" = CASE
    WHEN "activated_at" IS NOT NULL THEN 'ACTIVE'::"EvaluationCycleStatus"
    ELSE 'DRAFT'::"EvaluationCycleStatus"
  END,
  "updated_at" = CURRENT_TIMESTAMP
WHERE "status" = 'SCHEDULED';

UPDATE "evaluation_cycles"
SET
  "status" = 'COMPLETED',
  "completed_at" = COALESCE("completed_at", "cancelled_at", CURRENT_TIMESTAMP),
  "updated_at" = CURRENT_TIMESTAMP
WHERE "status" = 'CANCELLED';

ALTER TABLE "evaluation_cycles"
  ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "evaluation_cycles"
  ALTER COLUMN "status" TYPE "EvaluationCycleStatus_new"
  USING ("status"::text::"EvaluationCycleStatus_new");

DROP TYPE "EvaluationCycleStatus";
ALTER TYPE "EvaluationCycleStatus_new" RENAME TO "EvaluationCycleStatus";

ALTER TABLE "evaluation_cycles"
  ALTER COLUMN "status" SET DEFAULT 'DRAFT';

COMMIT;
