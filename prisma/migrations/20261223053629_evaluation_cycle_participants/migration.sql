-- CreateEnum
CREATE TYPE "EvaluationCycleParticipantGoalsStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'LOCKED', 'REJECTED_BY_EVALUATEE');

-- AlterEnum
ALTER TYPE "EvaluationFormSource" ADD VALUE 'GOAL_DERIVED';

-- AlterEnum
ALTER TYPE "EvaluationGoalRevisionSource" ADD VALUE 'COMPANY_ADMIN_EDIT';

-- AlterTable
ALTER TABLE "evaluation_assignments" ADD COLUMN     "cycle_participant_id" UUID;

-- AlterTable
ALTER TABLE "evaluation_cycles" ADD COLUMN     "enabled_relationships" JSONB;

-- CreateTable
CREATE TABLE "evaluation_cycle_participants" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "evaluatee_employee_id" UUID NOT NULL,
    "primary_goal_assignment_id" UUID,
    "goals_workflow_status" "EvaluationCycleParticipantGoalsStatus" NOT NULL DEFAULT 'DRAFT',
    "goals_submitted_for_agreement_at" TIMESTAMP(3),
    "evaluator_goals_approved_at" TIMESTAMP(3),
    "evaluator_goals_approved_by" UUID,
    "company_admin_goals_approved_at" TIMESTAMP(3),
    "company_admin_goals_approved_by" UUID,
    "evaluatee_goals_approved_at" TIMESTAMP(3),
    "evaluatee_goals_approved_by" UUID,
    "evaluatee_goals_rejected_at" TIMESTAMP(3),
    "evaluatee_goals_rejection_reason" TEXT,
    "goals_locked_at" TIMESTAMP(3),
    "goals_lock_revision_fingerprint" VARCHAR(128),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_cycle_participants_pkey" PRIMARY KEY ("id")
);

-- Backfill: one participant per (company, cycle, evaluatee) from existing assignments.
INSERT INTO "evaluation_cycle_participants" (
    "id",
    "company_id",
    "cycle_id",
    "evaluatee_employee_id",
    "goals_workflow_status",
    "created_at",
    "updated_at"
)
SELECT
    gen_random_uuid(),
    "company_id",
    "cycle_id",
    "evaluatee_employee_id",
    'DRAFT'::"EvaluationCycleParticipantGoalsStatus",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "evaluation_assignments"
GROUP BY "company_id", "cycle_id", "evaluatee_employee_id";

WITH "ranked_assignments" AS (
    SELECT
        a."id" AS "assignment_id",
        a."company_id",
        a."cycle_id",
        a."evaluatee_employee_id",
        a."goals_submitted_for_agreement_at",
        a."evaluator_goals_approved_at",
        a."evaluatee_goals_approved_at",
        ROW_NUMBER() OVER (
            PARTITION BY a."company_id", a."cycle_id", a."evaluatee_employee_id"
            ORDER BY
                CASE
                    WHEN a."relationship" = 'TOP_DOWN'
                         AND COALESCE(a."org_snapshot"->>'assignmentSource', '') = 'UNIT_DELEGATED' THEN 0
                    WHEN a."relationship" = 'TOP_DOWN' THEN 1
                    ELSE 2
                END,
                a."created_at" ASC
        ) AS "rn"
    FROM "evaluation_assignments" a
),
"goal_state" AS (
    SELECT
        a."company_id",
        a."cycle_id",
        a."evaluatee_employee_id",
        BOOL_OR(g."status" = 'LOCKED') AS "has_locked",
        BOOL_OR(g."status" = 'PENDING_AGREEMENT') AS "has_pending"
    FROM "evaluation_assignments" a
    LEFT JOIN "evaluation_goals" g
        ON g."assignment_id" = a."id"
        AND g."company_id" = a."company_id"
    GROUP BY a."company_id", a."cycle_id", a."evaluatee_employee_id"
)
UPDATE "evaluation_cycle_participants" p
SET
    "primary_goal_assignment_id" = r."assignment_id",
    "goals_submitted_for_agreement_at" = r."goals_submitted_for_agreement_at",
    "evaluator_goals_approved_at" = r."evaluator_goals_approved_at",
    "evaluatee_goals_approved_at" = r."evaluatee_goals_approved_at",
    "goals_workflow_status" = CASE
        WHEN gs."has_locked" THEN 'LOCKED'::"EvaluationCycleParticipantGoalsStatus"
        WHEN r."goals_submitted_for_agreement_at" IS NOT NULL OR gs."has_pending" THEN
            'PENDING_APPROVAL'::"EvaluationCycleParticipantGoalsStatus"
        ELSE 'DRAFT'::"EvaluationCycleParticipantGoalsStatus"
    END,
    "goals_locked_at" = CASE WHEN gs."has_locked" THEN CURRENT_TIMESTAMP ELSE NULL END,
    "updated_at" = CURRENT_TIMESTAMP
FROM "ranked_assignments" r
INNER JOIN "goal_state" gs
    ON gs."company_id" = r."company_id"
    AND gs."cycle_id" = r."cycle_id"
    AND gs."evaluatee_employee_id" = r."evaluatee_employee_id"
WHERE r."rn" = 1
  AND p."company_id" = r."company_id"
  AND p."cycle_id" = r."cycle_id"
  AND p."evaluatee_employee_id" = r."evaluatee_employee_id";

UPDATE "evaluation_assignments" a
SET "cycle_participant_id" = p."id"
FROM "evaluation_cycle_participants" p
WHERE a."company_id" = p."company_id"
  AND a."cycle_id" = p."cycle_id"
  AND a."evaluatee_employee_id" = p."evaluatee_employee_id";

ALTER TABLE "evaluation_assignments"
ALTER COLUMN "cycle_participant_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "evaluation_cycle_participants_company_id_cycle_id_idx" ON "evaluation_cycle_participants"("company_id", "cycle_id");

-- CreateIndex
CREATE INDEX "evaluation_cycle_participants_primary_goal_assignment_id_co_idx" ON "evaluation_cycle_participants"("primary_goal_assignment_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_cycle_participants_id_company_id_key" ON "evaluation_cycle_participants"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_cycle_participants_company_id_cycle_id_evaluatee_key" ON "evaluation_cycle_participants"("company_id", "cycle_id", "evaluatee_employee_id");

-- AddForeignKey
ALTER TABLE "evaluation_cycle_participants" ADD CONSTRAINT "evaluation_cycle_participants_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_cycle_participants" ADD CONSTRAINT "evaluation_cycle_participants_cycle_id_company_id_fkey" FOREIGN KEY ("cycle_id", "company_id") REFERENCES "evaluation_cycles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_cycle_participants" ADD CONSTRAINT "evaluation_cycle_participants_evaluatee_employee_id_compan_fkey" FOREIGN KEY ("evaluatee_employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_cycle_participants" ADD CONSTRAINT "evaluation_cycle_participants_primary_goal_assignment_id_c_fkey" FOREIGN KEY ("primary_goal_assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_cycle_participants" ADD CONSTRAINT "evaluation_cycle_participants_evaluator_goals_approved_by_fkey" FOREIGN KEY ("evaluator_goals_approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_cycle_participants" ADD CONSTRAINT "evaluation_cycle_participants_company_admin_goals_approved_fkey" FOREIGN KEY ("company_admin_goals_approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_cycle_participants" ADD CONSTRAINT "evaluation_cycle_participants_evaluatee_goals_approved_by_fkey" FOREIGN KEY ("evaluatee_goals_approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_cycle_participant_id_company_id_fkey" FOREIGN KEY ("cycle_participant_id", "company_id") REFERENCES "evaluation_cycle_participants"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
