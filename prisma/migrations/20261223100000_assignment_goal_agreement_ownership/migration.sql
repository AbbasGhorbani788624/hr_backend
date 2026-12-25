-- Move goal-agreement workflow ownership from participant to assignment (corrective).

-- CreateEnum
CREATE TYPE "EvaluationAssignmentGoalsWorkflowStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'LOCKED', 'REJECTED_BY_EVALUATEE');

-- AlterTable: assignment goal agreement fields
ALTER TABLE "evaluation_assignments" ADD COLUMN     "goals_workflow_status" "EvaluationAssignmentGoalsWorkflowStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "evaluator_goals_approved_by" UUID,
ADD COLUMN     "company_admin_goals_approved_at" TIMESTAMP(3),
ADD COLUMN     "company_admin_goals_approved_by" UUID,
ADD COLUMN     "evaluatee_goals_approved_by" UUID,
ADD COLUMN     "evaluatee_goals_rejected_at" TIMESTAMP(3),
ADD COLUMN     "evaluatee_goals_rejection_reason" TEXT,
ADD COLUMN     "goals_locked_at" TIMESTAMP(3),
ADD COLUMN     "goals_lock_revision_fingerprint" VARCHAR(128);

-- Per-assignment workflow from this assignment's own goals (independent sets).
UPDATE "evaluation_assignments" a
SET "goals_workflow_status" = CASE
    WHEN EXISTS (
        SELECT 1 FROM "evaluation_goals" g
        WHERE g."assignment_id" = a."id"
          AND g."company_id" = a."company_id"
          AND g."status" = 'LOCKED'
    ) THEN 'LOCKED'::"EvaluationAssignmentGoalsWorkflowStatus"
    WHEN a."goals_submitted_for_agreement_at" IS NOT NULL
      OR EXISTS (
        SELECT 1 FROM "evaluation_goals" g
        WHERE g."assignment_id" = a."id"
          AND g."company_id" = a."company_id"
          AND g."status" = 'PENDING_AGREEMENT'
    ) THEN 'PENDING_APPROVAL'::"EvaluationAssignmentGoalsWorkflowStatus"
    ELSE 'DRAFT'::"EvaluationAssignmentGoalsWorkflowStatus"
END;

-- Participant -> primary assignment: fill only empty destination fields (preserve existing assignment data).
UPDATE "evaluation_assignments" a
SET
    "goals_submitted_for_agreement_at" = COALESCE(
        a."goals_submitted_for_agreement_at",
        p."goals_submitted_for_agreement_at"
    ),
    "evaluator_goals_approved_at" = COALESCE(
        a."evaluator_goals_approved_at",
        p."evaluator_goals_approved_at"
    ),
    "evaluator_goals_approved_by" = COALESCE(
        a."evaluator_goals_approved_by",
        p."evaluator_goals_approved_by"
    ),
    "company_admin_goals_approved_at" = COALESCE(
        a."company_admin_goals_approved_at",
        p."company_admin_goals_approved_at"
    ),
    "company_admin_goals_approved_by" = COALESCE(
        a."company_admin_goals_approved_by",
        p."company_admin_goals_approved_by"
    ),
    "evaluatee_goals_approved_at" = COALESCE(
        a."evaluatee_goals_approved_at",
        p."evaluatee_goals_approved_at"
    ),
    "evaluatee_goals_approved_by" = COALESCE(
        a."evaluatee_goals_approved_by",
        p."evaluatee_goals_approved_by"
    ),
    "evaluatee_goals_rejected_at" = COALESCE(
        a."evaluatee_goals_rejected_at",
        p."evaluatee_goals_rejected_at"
    ),
    "evaluatee_goals_rejection_reason" = COALESCE(
        a."evaluatee_goals_rejection_reason",
        p."evaluatee_goals_rejection_reason"
    ),
    "goals_locked_at" = COALESCE(a."goals_locked_at", p."goals_locked_at"),
    "goals_lock_revision_fingerprint" = COALESCE(
        a."goals_lock_revision_fingerprint",
        p."goals_lock_revision_fingerprint"
    ),
    "goals_workflow_status" = CASE
        WHEN a."goals_workflow_status" = 'DRAFT'::"EvaluationAssignmentGoalsWorkflowStatus"
            AND p."goals_workflow_status"::text != 'DRAFT'
        THEN p."goals_workflow_status"::text::"EvaluationAssignmentGoalsWorkflowStatus"
        ELSE a."goals_workflow_status"
    END
FROM "evaluation_cycle_participants" p
WHERE p."primary_goal_assignment_id" = a."id"
  AND p."company_id" = a."company_id";

-- Drop participant goal workflow (FKs first)
ALTER TABLE "evaluation_cycle_participants" DROP CONSTRAINT IF EXISTS "evaluation_cycle_participants_evaluator_goals_approved_by_fkey";
ALTER TABLE "evaluation_cycle_participants" DROP CONSTRAINT IF EXISTS "evaluation_cycle_participants_company_admin_goals_approved_fkey";
ALTER TABLE "evaluation_cycle_participants" DROP CONSTRAINT IF EXISTS "evaluation_cycle_participants_evaluatee_goals_approved_by_fkey";

ALTER TABLE "evaluation_cycle_participants" DROP COLUMN "goals_workflow_status",
DROP COLUMN "goals_submitted_for_agreement_at",
DROP COLUMN "evaluator_goals_approved_at",
DROP COLUMN "evaluator_goals_approved_by",
DROP COLUMN "company_admin_goals_approved_at",
DROP COLUMN "company_admin_goals_approved_by",
DROP COLUMN "evaluatee_goals_approved_at",
DROP COLUMN "evaluatee_goals_approved_by",
DROP COLUMN "evaluatee_goals_rejected_at",
DROP COLUMN "evaluatee_goals_rejection_reason",
DROP COLUMN "goals_locked_at",
DROP COLUMN "goals_lock_revision_fingerprint";

-- DropEnum
DROP TYPE "EvaluationCycleParticipantGoalsStatus";

-- AddForeignKey
ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_evaluator_goals_approved_by_fkey" FOREIGN KEY ("evaluator_goals_approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_company_admin_goals_approved_by_fkey" FOREIGN KEY ("company_admin_goals_approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_evaluatee_goals_approved_by_fkey" FOREIGN KEY ("evaluatee_goals_approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;