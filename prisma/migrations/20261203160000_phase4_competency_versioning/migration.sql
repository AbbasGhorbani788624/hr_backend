-- Phase 4: Versioned competency expectation junctions

CREATE TYPE "CompetencyExpectationStatus" AS ENUM (
  'DRAFT',
  'PENDING_APPROVAL',
  'ACTIVE',
  'SUPERSEDED'
);

ALTER TABLE "job_competencies"
  ADD COLUMN "profile_id" UUID,
  ADD COLUMN "source" "EntityProfileContentSource" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "status" "CompetencyExpectationStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "ai_run_id" UUID;

ALTER TABLE "position_competencies"
  ADD COLUMN "profile_id" UUID,
  ADD COLUMN "source" "EntityProfileContentSource" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "status" "CompetencyExpectationStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "ai_run_id" UUID;

ALTER TABLE "company_competencies"
  ADD COLUMN "profile_id" UUID,
  ADD COLUMN "source" "EntityProfileContentSource" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "status" "CompetencyExpectationStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "ai_run_id" UUID;

ALTER TABLE "department_competencies"
  ADD COLUMN "profile_id" UUID,
  ADD COLUMN "source" "EntityProfileContentSource" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "status" "CompetencyExpectationStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "ai_run_id" UUID;

ALTER TABLE "person_competencies"
  ADD COLUMN "profile_id" UUID,
  ADD COLUMN "source" "EntityProfileContentSource" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "status" "CompetencyExpectationStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "ai_run_id" UUID;

-- Legacy rows (pre-versioning): treat as active admin expectations without a profile version.
UPDATE "job_competencies"
SET "status" = 'ACTIVE', "source" = 'ADMIN'
WHERE "profile_id" IS NULL;

UPDATE "position_competencies"
SET "status" = 'ACTIVE', "source" = 'ADMIN'
WHERE "profile_id" IS NULL;

UPDATE "company_competencies"
SET "status" = 'ACTIVE', "source" = 'ADMIN'
WHERE "profile_id" IS NULL;

UPDATE "department_competencies"
SET "status" = 'ACTIVE', "source" = 'ADMIN'
WHERE "profile_id" IS NULL;

UPDATE "person_competencies"
SET "status" = 'ACTIVE', "source" = 'ADMIN'
WHERE "profile_id" IS NULL;

DROP INDEX IF EXISTS "job_competencies_job_id_competency_id_key";
DROP INDEX IF EXISTS "position_competencies_position_id_competency_id_key";
DROP INDEX IF EXISTS "company_competencies_company_id_competency_id_key";
DROP INDEX IF EXISTS "department_competencies_department_id_competency_id_key";
DROP INDEX IF EXISTS "person_competencies_employee_id_competency_id_key";

CREATE UNIQUE INDEX "job_competencies_job_id_competency_id_profile_id_key"
  ON "job_competencies"("job_id", "competency_id", "profile_id") NULLS NOT DISTINCT;

CREATE UNIQUE INDEX "position_competencies_position_id_competency_id_profile_id_key"
  ON "position_competencies"("position_id", "competency_id", "profile_id") NULLS NOT DISTINCT;

CREATE UNIQUE INDEX "company_competencies_company_id_competency_id_profile_id_key"
  ON "company_competencies"("company_id", "competency_id", "profile_id") NULLS NOT DISTINCT;

CREATE UNIQUE INDEX "department_competencies_department_id_competency_id_profile_id_key"
  ON "department_competencies"("department_id", "competency_id", "profile_id") NULLS NOT DISTINCT;

CREATE UNIQUE INDEX "person_competencies_employee_id_competency_id_profile_id_key"
  ON "person_competencies"("employee_id", "competency_id", "profile_id") NULLS NOT DISTINCT;

CREATE UNIQUE INDEX "job_competencies_active_per_owner_key"
  ON "job_competencies"("company_id", "job_id", "competency_id")
  WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "position_competencies_active_per_owner_key"
  ON "position_competencies"("company_id", "position_id", "competency_id")
  WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "company_competencies_active_per_owner_key"
  ON "company_competencies"("company_id", "competency_id")
  WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "department_competencies_active_per_owner_key"
  ON "department_competencies"("company_id", "department_id", "competency_id")
  WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "person_competencies_active_per_owner_key"
  ON "person_competencies"("company_id", "employee_id", "competency_id")
  WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE INDEX "job_competencies_company_id_job_id_status_idx"
  ON "job_competencies"("company_id", "job_id", "status");

CREATE INDEX "job_competencies_profile_id_status_idx"
  ON "job_competencies"("profile_id", "status");

CREATE INDEX "job_competencies_ai_run_id_idx"
  ON "job_competencies"("ai_run_id");

CREATE INDEX "position_competencies_company_id_position_id_status_idx"
  ON "position_competencies"("company_id", "position_id", "status");

CREATE INDEX "position_competencies_profile_id_status_idx"
  ON "position_competencies"("profile_id", "status");

CREATE INDEX "position_competencies_ai_run_id_idx"
  ON "position_competencies"("ai_run_id");

CREATE INDEX "company_competencies_profile_id_status_idx"
  ON "company_competencies"("profile_id", "status");

CREATE INDEX "company_competencies_ai_run_id_idx"
  ON "company_competencies"("ai_run_id");

CREATE INDEX "department_competencies_company_id_department_id_status_idx"
  ON "department_competencies"("company_id", "department_id", "status");

CREATE INDEX "department_competencies_profile_id_status_idx"
  ON "department_competencies"("profile_id", "status");

CREATE INDEX "department_competencies_ai_run_id_idx"
  ON "department_competencies"("ai_run_id");

CREATE INDEX "person_competencies_company_id_employee_id_status_idx"
  ON "person_competencies"("company_id", "employee_id", "status");

CREATE INDEX "person_competencies_profile_id_status_idx"
  ON "person_competencies"("profile_id", "status");

CREATE INDEX "person_competencies_ai_run_id_idx"
  ON "person_competencies"("ai_run_id");

ALTER TABLE "job_competencies"
  ADD CONSTRAINT "job_competencies_profile_id_company_id_fkey"
  FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "job_competencies"
  ADD CONSTRAINT "job_competencies_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "position_competencies"
  ADD CONSTRAINT "position_competencies_profile_id_company_id_fkey"
  FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "position_competencies"
  ADD CONSTRAINT "position_competencies_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "company_competencies"
  ADD CONSTRAINT "company_competencies_profile_id_company_id_fkey"
  FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "company_competencies"
  ADD CONSTRAINT "company_competencies_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "department_competencies"
  ADD CONSTRAINT "department_competencies_profile_id_company_id_fkey"
  FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "department_competencies"
  ADD CONSTRAINT "department_competencies_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "person_competencies"
  ADD CONSTRAINT "person_competencies_profile_id_company_id_fkey"
  FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "person_competencies"
  ADD CONSTRAINT "person_competencies_ai_run_id_company_id_fkey"
  FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;