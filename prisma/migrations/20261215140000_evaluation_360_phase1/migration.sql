-- Evaluation 360 phase 1: department sales flag, cycles, assignments, phases, external contacts

CREATE TYPE "EvaluationCycleStatus" AS ENUM (
  'DRAFT',
  'SCHEDULED',
  'ACTIVE',
  'COMPLETED',
  'CANCELLED'
);

CREATE TYPE "EvaluationAssignmentStatus" AS ENUM (
  'PENDING',
  'ACTIVE',
  'CLOSED',
  'COMPLETED',
  'CANCELLED'
);

CREATE TYPE "EvaluationPhaseKind" AS ENUM ('INITIAL', 'DURING', 'FINAL');

CREATE TYPE "EvaluationPhaseStatus" AS ENUM ('UPCOMING', 'OPEN', 'CLOSED');

CREATE TYPE "EvaluationRelationship" AS ENUM (
  'TOP_DOWN',
  'BOTTOM_UP',
  'PEER',
  'INTERNAL_CUSTOMER',
  'EXTERNAL_CUSTOMER'
);

CREATE TYPE "EvaluationCloseReason" AS ENUM (
  'INITIAL_GOAL_AGREEMENT_EXPIRED',
  'PHASE_TASKS_INCOMPLETE',
  'ADMIN_CANCELLED',
  'OTHER'
);

ALTER TABLE "departments"
  ADD COLUMN IF NOT EXISTS "is_sales_unit" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "evaluation_external_contacts" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "display_name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "organization" VARCHAR(300),
  "phone" VARCHAR(50),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_external_contacts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_cycles" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "cycle_number" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "purpose" TEXT,
  "status" "EvaluationCycleStatus" NOT NULL DEFAULT 'DRAFT',
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "initial_ends_at" TIMESTAMP(3) NOT NULL,
  "during_ends_at" TIMESTAMP(3) NOT NULL,
  "final_ends_at" TIMESTAMP(3) NOT NULL,
  "created_by" UUID NOT NULL,
  "activated_at" TIMESTAMP(3),
  "completed_at" TIMESTAMP(3),
  "cancelled_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_cycles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_assignments" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "cycle_id" UUID NOT NULL,
  "relationship" "EvaluationRelationship",
  "status" "EvaluationAssignmentStatus" NOT NULL DEFAULT 'PENDING',
  "close_reason" "EvaluationCloseReason",
  "close_reason_detail" TEXT,
  "closed_at" TIMESTAMP(3),
  "evaluatee_employee_id" UUID NOT NULL,
  "evaluator_employee_id" UUID,
  "evaluator_external_contact_id" UUID,
  "org_snapshot" JSONB,
  "current_phase" "EvaluationPhaseKind",
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_assignment_phases" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "phase" "EvaluationPhaseKind" NOT NULL,
  "status" "EvaluationPhaseStatus" NOT NULL DEFAULT 'UPCOMING',
  "opens_at" TIMESTAMP(3) NOT NULL,
  "closes_at" TIMESTAMP(3) NOT NULL,
  "closed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "evaluation_assignment_phases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_external_contacts_id_company_id_key"
  ON "evaluation_external_contacts"("id", "company_id");
CREATE UNIQUE INDEX "evaluation_external_contacts_company_id_email_key"
  ON "evaluation_external_contacts"("company_id", "email");
CREATE INDEX "evaluation_external_contacts_company_id_is_active_idx"
  ON "evaluation_external_contacts"("company_id", "is_active");

CREATE UNIQUE INDEX "evaluation_cycles_id_company_id_key"
  ON "evaluation_cycles"("id", "company_id");
CREATE UNIQUE INDEX "evaluation_cycles_company_id_cycle_number_key"
  ON "evaluation_cycles"("company_id", "cycle_number");
CREATE INDEX "evaluation_cycles_company_id_status_start_date_idx"
  ON "evaluation_cycles"("company_id", "status", "start_date");

CREATE UNIQUE INDEX "evaluation_assignments_id_company_id_key"
  ON "evaluation_assignments"("id", "company_id");
CREATE UNIQUE INDEX "evaluation_assignments_company_id_cycle_id_evaluatee_employee_key"
  ON "evaluation_assignments"("company_id", "cycle_id", "evaluatee_employee_id");
CREATE INDEX "evaluation_assignments_company_id_cycle_id_status_idx"
  ON "evaluation_assignments"("company_id", "cycle_id", "status");
CREATE INDEX "evaluation_assignments_company_id_evaluator_employee_id_status_idx"
  ON "evaluation_assignments"("company_id", "evaluator_employee_id", "status");
CREATE INDEX "evaluation_assignments_company_id_evaluatee_employee_id_status_idx"
  ON "evaluation_assignments"("company_id", "evaluatee_employee_id", "status");

CREATE UNIQUE INDEX "evaluation_assignment_phases_id_company_id_key"
  ON "evaluation_assignment_phases"("id", "company_id");
CREATE UNIQUE INDEX "evaluation_assignment_phases_company_id_assignment_id_phase_key"
  ON "evaluation_assignment_phases"("company_id", "assignment_id", "phase");

ALTER TABLE "evaluation_external_contacts"
  ADD CONSTRAINT "evaluation_external_contacts_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_cycles"
  ADD CONSTRAINT "evaluation_cycles_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evaluation_cycles"
  ADD CONSTRAINT "evaluation_cycles_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_assignments"
  ADD CONSTRAINT "evaluation_assignments_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evaluation_assignments"
  ADD CONSTRAINT "evaluation_assignments_cycle_id_company_id_fkey"
  FOREIGN KEY ("cycle_id", "company_id") REFERENCES "evaluation_cycles"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "evaluation_assignments"
  ADD CONSTRAINT "evaluation_assignments_evaluatee_employee_id_company_id_fkey"
  FOREIGN KEY ("evaluatee_employee_id", "company_id") REFERENCES "employees"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "evaluation_assignments"
  ADD CONSTRAINT "evaluation_assignments_evaluator_employee_id_company_id_fkey"
  FOREIGN KEY ("evaluator_employee_id", "company_id") REFERENCES "employees"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "evaluation_assignments"
  ADD CONSTRAINT "evaluation_assignments_evaluator_external_contact_id_company_fkey"
  FOREIGN KEY ("evaluator_external_contact_id", "company_id") REFERENCES "evaluation_external_contacts"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_assignment_phases"
  ADD CONSTRAINT "evaluation_assignment_phases_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evaluation_assignment_phases"
  ADD CONSTRAINT "evaluation_assignment_phases_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_assignments"
  ADD CONSTRAINT "evaluation_assignments_evaluator_xor_check" CHECK (
    (
      "evaluator_employee_id" IS NOT NULL
      AND "evaluator_external_contact_id" IS NULL
    )
    OR (
      "evaluator_employee_id" IS NULL
      AND "evaluator_external_contact_id" IS NOT NULL
    )
    OR (
      "evaluator_employee_id" IS NULL
      AND "evaluator_external_contact_id" IS NULL
    )
  );

ALTER TABLE "evaluation_assignments"
  ADD CONSTRAINT "evaluation_assignments_not_self_check" CHECK (
    "evaluator_employee_id" IS NULL
    OR "evaluator_employee_id" <> "evaluatee_employee_id"
  );