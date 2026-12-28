-- CreateEnum
CREATE TYPE "EvaluationDevelopmentHorizon" AS ENUM (
  'ONE_MONTH',
  'ONE_TO_THREE_MONTHS',
  'THREE_TO_SIX_MONTHS',
  'SIX_TO_TWELVE_MONTHS',
  'TWELVE_TO_TWENTY_FOUR_MONTHS'
);

-- CreateEnum
CREATE TYPE "EvaluationDevelopmentPlanStatus" AS ENUM (
  'GENERATING_NARRATIVE',
  'NARRATIVE_READY',
  'GENERATING_ACTIONS',
  'ACTIONS_DRAFT',
  'LOCKED',
  'FAILED'
);

-- AlterEnum
ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'DEVELOPMENT_PLAN_NARRATIVE';
ALTER TYPE "EvaluationAiRunKind" ADD VALUE 'DEVELOPMENT_PLAN_ACTIONS';

-- CreateTable
CREATE TABLE "evaluation_development_plans" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "status" "EvaluationDevelopmentPlanStatus" NOT NULL DEFAULT 'GENERATING_NARRATIVE',
    "plan_content" JSONB,
    "narrative_error" TEXT,
    "action_context_notes" TEXT,
    "horizon" "EvaluationDevelopmentHorizon",
    "narrative_ai_run_id" UUID,
    "actions_ai_run_id" UUID,
    "actions_error" TEXT,
    "locked_at" TIMESTAMP(3),
    "locked_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_development_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_development_actions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "prerequisite_action_id" UUID,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_development_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_development_plans_id_company_id_key" ON "evaluation_development_plans"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_development_plans_assignment_id_company_id_key" ON "evaluation_development_plans"("assignment_id", "company_id");

-- CreateIndex
CREATE INDEX "evaluation_development_plans_company_id_status_idx" ON "evaluation_development_plans"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_development_actions_id_company_id_key" ON "evaluation_development_actions"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_development_actions_company_id_plan_id_sort_order_key" ON "evaluation_development_actions"("company_id", "plan_id", "sort_order");

-- CreateIndex
CREATE INDEX "evaluation_development_actions_company_id_plan_id_idx" ON "evaluation_development_actions"("company_id", "plan_id");

-- CreateIndex
CREATE INDEX "evaluation_development_actions_prerequisite_action_id_company_id_idx" ON "evaluation_development_actions"("prerequisite_action_id", "company_id");

-- AddForeignKey
ALTER TABLE "evaluation_development_plans" ADD CONSTRAINT "evaluation_development_plans_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_development_plans" ADD CONSTRAINT "evaluation_development_plans_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_development_plans" ADD CONSTRAINT "evaluation_development_plans_locked_by_fkey" FOREIGN KEY ("locked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_development_actions" ADD CONSTRAINT "evaluation_development_actions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_development_actions" ADD CONSTRAINT "evaluation_development_actions_plan_id_company_id_fkey" FOREIGN KEY ("plan_id", "company_id") REFERENCES "evaluation_development_plans"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_development_actions" ADD CONSTRAINT "evaluation_development_actions_prerequisite_action_id_company_id_fkey" FOREIGN KEY ("prerequisite_action_id", "company_id") REFERENCES "evaluation_development_actions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;