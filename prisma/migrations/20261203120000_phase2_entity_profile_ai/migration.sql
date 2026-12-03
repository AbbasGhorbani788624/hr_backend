-- Phase 2: EntityProfile, EntityProfileSection, AiRun
-- See docs/BUSINESS_RULES_PHASE1.md and database_constraints.sql (entity profile section).

-- CreateEnum
CREATE TYPE "EntityProfileScope" AS ENUM ('COMPANY', 'DEPARTMENT', 'POSITION', 'JOB', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "EntityProfileStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "EntityProfileSectionType" AS ENUM ('PERFORMANCE', 'COMPETENCY');

-- CreateEnum
CREATE TYPE "EntityProfileSectionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "EntityProfileContentSource" AS ENUM ('ADMIN', 'AI', 'EMPLOYEE_INPUT');

-- CreateEnum
CREATE TYPE "AiRunTargetSection" AS ENUM ('PERFORMANCE', 'COMPETENCY');

-- CreateEnum
CREATE TYPE "AiRunStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'APPLIED');

-- CreateTable
CREATE TABLE "entity_profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "scope" "EntityProfileScope" NOT NULL,
    "department_id" UUID,
    "position_id" UUID,
    "job_id" UUID,
    "employee_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "EntityProfileStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" DATE,
    "effective_to" DATE,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "activated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "entity_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entity_profile_sections" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "section_type" "EntityProfileSectionType" NOT NULL,
    "source" "EntityProfileContentSource" NOT NULL,
    "status" "EntityProfileSectionStatus" NOT NULL DEFAULT 'DRAFT',
    "summary" TEXT,
    "ai_run_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "entity_profile_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "scope" "EntityProfileScope" NOT NULL,
    "department_id" UUID,
    "position_id" UUID,
    "job_id" UUID,
    "employee_id" UUID,
    "entity_profile_id" UUID,
    "target_section" "AiRunTargetSection" NOT NULL,
    "status" "AiRunStatus" NOT NULL DEFAULT 'PENDING',
    "input_snapshot" JSONB NOT NULL,
    "input_hash" TEXT NOT NULL,
    "output" JSONB,
    "model" TEXT,
    "prompt_version" TEXT,
    "error" TEXT,
    "idempotency_key" TEXT,
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_scope_status_idx" ON "entity_profiles"("company_id", "scope", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_department_id_status_idx" ON "entity_profiles"("company_id", "department_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_position_id_status_idx" ON "entity_profiles"("company_id", "position_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_job_id_status_idx" ON "entity_profiles"("company_id", "job_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_employee_id_status_idx" ON "entity_profiles"("company_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_created_by_idx" ON "entity_profiles"("created_by");

-- CreateIndex
CREATE INDEX "entity_profiles_approved_by_idx" ON "entity_profiles"("approved_by");

-- CreateIndex
CREATE UNIQUE INDEX "entity_profiles_id_company_id_key" ON "entity_profiles"("id", "company_id");

CREATE UNIQUE INDEX "entity_profiles_owner_version_key" ON "entity_profiles" (
    "company_id",
    "scope",
    "department_id",
    "position_id",
    "job_id",
    "employee_id",
    "version"
) NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "entity_profile_sections_profile_id_status_idx" ON "entity_profile_sections"("profile_id", "status");

-- CreateIndex
CREATE INDEX "entity_profile_sections_ai_run_id_idx" ON "entity_profile_sections"("ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "entity_profile_sections_profile_id_section_type_key" ON "entity_profile_sections"("profile_id", "section_type");

-- CreateIndex
CREATE UNIQUE INDEX "entity_profile_sections_id_company_id_key" ON "entity_profile_sections"("id", "company_id");

-- CreateIndex
CREATE INDEX "ai_runs_company_id_scope_status_idx" ON "ai_runs"("company_id", "scope", "status");

-- CreateIndex
CREATE INDEX "ai_runs_company_id_entity_profile_id_idx" ON "ai_runs"("company_id", "entity_profile_id");

-- CreateIndex
CREATE INDEX "ai_runs_requested_by_idx" ON "ai_runs"("requested_by");

-- CreateIndex
CREATE INDEX "ai_runs_approved_by_idx" ON "ai_runs"("approved_by");

-- CreateIndex
CREATE UNIQUE INDEX "ai_runs_id_company_id_key" ON "ai_runs"("id", "company_id");

CREATE UNIQUE INDEX "ai_runs_idempotency_key" ON "ai_runs" ("company_id", "idempotency_key")
WHERE "idempotency_key" IS NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "entity_profiles_active_company_key" ON "entity_profiles" ("company_id")
WHERE "scope" = 'COMPANY' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_department_key" ON "entity_profiles" ("company_id", "department_id")
WHERE "scope" = 'DEPARTMENT' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_position_key" ON "entity_profiles" ("company_id", "position_id")
WHERE "scope" = 'POSITION' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_job_key" ON "entity_profiles" ("company_id", "job_id")
WHERE "scope" = 'JOB' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_employee_key" ON "entity_profiles" ("company_id", "employee_id")
WHERE "scope" = 'EMPLOYEE' AND "status" = 'ACTIVE';

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_department_id_company_id_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_profile_sections" ADD CONSTRAINT "entity_profile_sections_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profile_sections" ADD CONSTRAINT "entity_profile_sections_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_department_id_company_id_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_entity_profile_id_company_id_fkey" FOREIGN KEY ("entity_profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "entity_profiles"
  ADD CONSTRAINT "entity_profiles_version_check" CHECK (version >= 1);

ALTER TABLE "entity_profiles"
  ADD CONSTRAINT "entity_profiles_effective_dates_check" CHECK (
    effective_to IS NULL
    OR effective_from IS NULL
    OR effective_to >= effective_from
  );

ALTER TABLE "entity_profiles"
  ADD CONSTRAINT "entity_profiles_owner_check" CHECK (
    (
      scope = 'COMPANY'
      AND department_id IS NULL
      AND position_id IS NULL
      AND job_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'DEPARTMENT'
      AND department_id IS NOT NULL
      AND position_id IS NULL
      AND job_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'POSITION'
      AND position_id IS NOT NULL
      AND department_id IS NULL
      AND job_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'JOB'
      AND job_id IS NOT NULL
      AND department_id IS NULL
      AND position_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'EMPLOYEE'
      AND employee_id IS NOT NULL
      AND department_id IS NULL
      AND position_id IS NULL
      AND job_id IS NULL
    )
  );

ALTER TABLE "ai_runs"
  ADD CONSTRAINT "ai_runs_owner_check" CHECK (
    (
      scope = 'COMPANY'
      AND department_id IS NULL
      AND position_id IS NULL
      AND job_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'DEPARTMENT'
      AND department_id IS NOT NULL
      AND position_id IS NULL
      AND job_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'POSITION'
      AND position_id IS NOT NULL
      AND department_id IS NULL
      AND job_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'JOB'
      AND job_id IS NOT NULL
      AND department_id IS NULL
      AND position_id IS NULL
      AND employee_id IS NULL
    )
    OR (
      scope = 'EMPLOYEE'
      AND employee_id IS NOT NULL
      AND department_id IS NULL
      AND position_id IS NULL
      AND job_id IS NULL
    )
  );