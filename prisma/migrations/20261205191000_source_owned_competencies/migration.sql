ALTER TABLE "entity_profiles"
ADD COLUMN "content_source" "EntityProfileContentSource" NOT NULL DEFAULT 'MANAGER';

UPDATE "entity_profile_sections"
SET "source" = 'MANAGER'
WHERE "source" IN ('ADMIN', 'AI');

UPDATE "company_competencies" SET "source" = 'MANAGER' WHERE "source" = 'ADMIN';
UPDATE "department_competencies" SET "source" = 'MANAGER' WHERE "source" = 'ADMIN';
UPDATE "position_competencies" SET "source" = 'MANAGER' WHERE "source" = 'ADMIN';
UPDATE "job_competencies" SET "source" = 'MANAGER' WHERE "source" = 'ADMIN';
UPDATE "person_competencies" SET "source" = 'MANAGER' WHERE "source" = 'ADMIN';
UPDATE "performance_goal_definitions" SET "source" = 'MANAGER' WHERE "source" = 'ADMIN';

ALTER TABLE "company_competencies" ALTER COLUMN "source" SET DEFAULT 'MANAGER';
ALTER TABLE "department_competencies" ALTER COLUMN "source" SET DEFAULT 'MANAGER';
ALTER TABLE "position_competencies" ALTER COLUMN "source" SET DEFAULT 'MANAGER';
ALTER TABLE "job_competencies" ALTER COLUMN "source" SET DEFAULT 'MANAGER';
ALTER TABLE "person_competencies" ALTER COLUMN "source" SET DEFAULT 'MANAGER';

CREATE OR REPLACE FUNCTION enforce_ai_run_profile_source_owner()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  profile_scope "EntityProfileScope";
  profile_company_id uuid;
  profile_source "EntityProfileContentSource";
  profile_department_id uuid;
  profile_position_id uuid;
  profile_job_id uuid;
  profile_employee_id uuid;
BEGIN
  IF NEW."entity_profile_id" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT "scope", "company_id", "content_source", "department_id",
         "position_id", "job_id", "employee_id"
  INTO profile_scope, profile_company_id, profile_source, profile_department_id,
       profile_position_id, profile_job_id, profile_employee_id
  FROM "entity_profiles"
  WHERE "id" = NEW."entity_profile_id";

  IF NOT FOUND
     OR profile_source <> 'AI'
     OR NEW."company_id" <> profile_company_id
     OR NEW."scope" <> profile_scope
     OR NEW."department_id" IS DISTINCT FROM profile_department_id
     OR NEW."position_id" IS DISTINCT FROM profile_position_id
     OR NEW."job_id" IS DISTINCT FROM profile_job_id
     OR NEW."employee_id" IS DISTINCT FROM profile_employee_id THEN
    RAISE EXCEPTION 'AI run must reference a matching AI-owned profile'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ai_runs_profile_source_owner"
BEFORE INSERT OR UPDATE OF "company_id", "scope", "department_id", "position_id",
  "job_id", "employee_id", "entity_profile_id"
ON "ai_runs"
FOR EACH ROW EXECUTE FUNCTION enforce_ai_run_profile_source_owner();

ALTER TABLE "entity_profiles"
ADD CONSTRAINT "entity_profiles_owner_check"
CHECK (
  ("scope" = 'COMPANY' AND "department_id" IS NULL AND "position_id" IS NULL AND "job_id" IS NULL AND "employee_id" IS NULL)
  OR ("scope" = 'DEPARTMENT' AND "department_id" IS NOT NULL AND "position_id" IS NULL AND "job_id" IS NULL AND "employee_id" IS NULL)
  OR ("scope" = 'POSITION' AND "position_id" IS NOT NULL AND "department_id" IS NULL AND "job_id" IS NULL AND "employee_id" IS NULL)
  OR ("scope" = 'JOB' AND "job_id" IS NOT NULL AND "department_id" IS NULL AND "position_id" IS NULL AND "employee_id" IS NULL)
  OR ("scope" = 'EMPLOYEE' AND "employee_id" IS NOT NULL AND "department_id" IS NULL AND "position_id" IS NULL AND "job_id" IS NULL)
);

ALTER TABLE "entity_profiles"
ADD CONSTRAINT "entity_profiles_version_check" CHECK ("version" >= 1);

ALTER TABLE "entity_profiles"
ADD CONSTRAINT "entity_profiles_effective_dates_check"
CHECK ("effective_to" IS NULL OR "effective_from" IS NULL OR "effective_to" >= "effective_from");

DROP INDEX IF EXISTS "entity_profiles_owner_version_key";
CREATE UNIQUE INDEX "entity_profiles_owner_source_version_key"
ON "entity_profiles" (
  "company_id", "scope", "department_id", "position_id", "job_id",
  "employee_id", "content_source", "version"
)
NULLS NOT DISTINCT;

DROP INDEX IF EXISTS "entity_profiles_active_company_key";
DROP INDEX IF EXISTS "entity_profiles_active_department_key";
DROP INDEX IF EXISTS "entity_profiles_active_position_key";
DROP INDEX IF EXISTS "entity_profiles_active_job_key";
DROP INDEX IF EXISTS "entity_profiles_active_employee_key";

CREATE UNIQUE INDEX "entity_profiles_active_company_source_key"
ON "entity_profiles" ("company_id", "content_source")
WHERE "scope" = 'COMPANY' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_department_source_key"
ON "entity_profiles" ("company_id", "department_id", "content_source")
WHERE "scope" = 'DEPARTMENT' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_position_source_key"
ON "entity_profiles" ("company_id", "position_id", "content_source")
WHERE "scope" = 'POSITION' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_job_source_key"
ON "entity_profiles" ("company_id", "job_id", "content_source")
WHERE "scope" = 'JOB' AND "status" = 'ACTIVE';

CREATE UNIQUE INDEX "entity_profiles_active_employee_source_key"
ON "entity_profiles" ("company_id", "employee_id", "content_source")
WHERE "scope" = 'EMPLOYEE' AND "status" = 'ACTIVE';

DROP INDEX IF EXISTS "job_competencies_active_per_owner_key";
DROP INDEX IF EXISTS "position_competencies_active_per_owner_key";
DROP INDEX IF EXISTS "company_competencies_active_per_owner_key";
DROP INDEX IF EXISTS "department_competencies_active_per_owner_key";
DROP INDEX IF EXISTS "person_competencies_active_per_owner_key";

CREATE UNIQUE INDEX "job_competencies_active_per_owner_source_key"
ON "job_competencies" ("company_id", "job_id", "competency_id", "source")
WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "position_competencies_active_per_owner_source_key"
ON "position_competencies" ("company_id", "position_id", "competency_id", "source")
WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "company_competencies_active_per_owner_source_key"
ON "company_competencies" ("company_id", "competency_id", "source")
WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "department_competencies_active_per_owner_source_key"
ON "department_competencies" ("company_id", "department_id", "competency_id", "source")
WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE UNIQUE INDEX "person_competencies_active_per_owner_source_key"
ON "person_competencies" ("company_id", "employee_id", "competency_id", "source")
WHERE "status" = 'ACTIVE' AND "profile_id" IS NOT NULL;

CREATE OR REPLACE FUNCTION enforce_competency_profile_source_owner()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  profile_scope "EntityProfileScope";
  profile_company_id uuid;
  profile_source "EntityProfileContentSource";
  profile_department_id uuid;
  profile_position_id uuid;
  profile_job_id uuid;
  profile_employee_id uuid;
  run_company_id uuid;
  run_scope "EntityProfileScope";
  run_department_id uuid;
  run_position_id uuid;
  run_job_id uuid;
  run_employee_id uuid;
  run_profile_id uuid;
  run_target_section "AiRunTargetSection";
  run_status "AiRunStatus";
  owner_matches boolean;
BEGIN
  IF NEW."source" = 'AI' AND NEW."profile_id" IS NULL THEN
    RAISE EXCEPTION 'AI competency line must reference an AI profile'
      USING ERRCODE = '23514';
  END IF;

  IF NEW."profile_id" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT "scope", "company_id", "content_source", "department_id",
         "position_id", "job_id", "employee_id"
  INTO profile_scope, profile_company_id, profile_source, profile_department_id,
       profile_position_id, profile_job_id, profile_employee_id
  FROM "entity_profiles"
  WHERE "id" = NEW."profile_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'entity profile not found for competency line'
      USING ERRCODE = '23503';
  END IF;

  owner_matches := CASE TG_TABLE_NAME
    WHEN 'company_competencies' THEN
      profile_scope = 'COMPANY'
      AND profile_company_id = NEW."company_id"
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_job_id IS NULL AND profile_employee_id IS NULL
    WHEN 'department_competencies' THEN
      profile_scope = 'DEPARTMENT'
      AND profile_company_id = NEW."company_id"
      AND profile_department_id = NEW."department_id"
      AND profile_position_id IS NULL AND profile_job_id IS NULL
      AND profile_employee_id IS NULL
    WHEN 'position_competencies' THEN
      profile_scope = 'POSITION'
      AND profile_company_id = NEW."company_id"
      AND profile_position_id = NEW."position_id"
      AND profile_department_id IS NULL AND profile_job_id IS NULL
      AND profile_employee_id IS NULL
    WHEN 'job_competencies' THEN
      profile_scope = 'JOB'
      AND profile_company_id = NEW."company_id"
      AND profile_job_id = NEW."job_id"
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_employee_id IS NULL
    WHEN 'person_competencies' THEN
      profile_scope = 'EMPLOYEE'
      AND profile_company_id = NEW."company_id"
      AND profile_employee_id = NEW."employee_id"
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_job_id IS NULL
    ELSE false
  END;

  IF NOT owner_matches OR profile_source <> NEW."source" THEN
    RAISE EXCEPTION 'competency line source or owner does not match entity profile'
      USING ERRCODE = '23514';
  END IF;

  IF NEW."source" = 'AI' AND NEW."ai_run_id" IS NULL THEN
    RAISE EXCEPTION 'AI competency line must reference an AI run'
      USING ERRCODE = '23514';
  END IF;

  IF NEW."source" = 'AI' THEN
    SELECT "company_id", "scope", "department_id", "position_id", "job_id",
           "employee_id", "entity_profile_id", "target_section", "status"
    INTO run_company_id, run_scope, run_department_id, run_position_id,
         run_job_id, run_employee_id, run_profile_id, run_target_section,
         run_status
    FROM "ai_runs"
    WHERE "id" = NEW."ai_run_id";

    IF NOT FOUND
       OR run_company_id <> NEW."company_id"
       OR run_scope <> profile_scope
       OR run_department_id IS DISTINCT FROM profile_department_id
       OR run_position_id IS DISTINCT FROM profile_position_id
       OR run_job_id IS DISTINCT FROM profile_job_id
       OR run_employee_id IS DISTINCT FROM profile_employee_id
       OR (run_profile_id IS NOT NULL AND run_profile_id <> NEW."profile_id")
       OR run_target_section <> 'COMPETENCY'
       OR run_status NOT IN ('APPROVED', 'APPLIED') THEN
      RAISE EXCEPTION 'AI competency line must reference an approved matching AI run'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW."source" = 'MANAGER' AND NEW."ai_run_id" IS NOT NULL THEN
    RAISE EXCEPTION 'manager competency line cannot reference an AI run'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "company_competencies_profile_source_owner"
BEFORE INSERT OR UPDATE OF "company_id", "profile_id", "source", "ai_run_id"
ON "company_competencies"
FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

CREATE TRIGGER "department_competencies_profile_source_owner"
BEFORE INSERT OR UPDATE OF "company_id", "department_id", "profile_id", "source", "ai_run_id"
ON "department_competencies"
FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

CREATE TRIGGER "position_competencies_profile_source_owner"
BEFORE INSERT OR UPDATE OF "company_id", "position_id", "profile_id", "source", "ai_run_id"
ON "position_competencies"
FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

CREATE TRIGGER "job_competencies_profile_source_owner"
BEFORE INSERT OR UPDATE OF "company_id", "job_id", "profile_id", "source", "ai_run_id"
ON "job_competencies"
FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

CREATE TRIGGER "person_competencies_profile_source_owner"
BEFORE INSERT OR UPDATE OF "company_id", "employee_id", "profile_id", "source", "ai_run_id"
ON "person_competencies"
FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();
