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

  IF TG_TABLE_NAME = 'company_competencies' THEN
    owner_matches :=
      profile_scope = 'COMPANY'
      AND profile_company_id = NEW."company_id"
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_job_id IS NULL AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'department_competencies' THEN
    owner_matches :=
      profile_scope = 'DEPARTMENT'
      AND profile_company_id = NEW."company_id"
      AND profile_department_id = NEW."department_id"
      AND profile_position_id IS NULL AND profile_job_id IS NULL
      AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'position_competencies' THEN
    owner_matches :=
      profile_scope = 'POSITION'
      AND profile_company_id = NEW."company_id"
      AND profile_position_id = NEW."position_id"
      AND profile_department_id IS NULL AND profile_job_id IS NULL
      AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'job_competencies' THEN
    owner_matches :=
      profile_scope = 'JOB'
      AND profile_company_id = NEW."company_id"
      AND profile_job_id = NEW."job_id"
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'person_competencies' THEN
    owner_matches :=
      profile_scope = 'EMPLOYEE'
      AND profile_company_id = NEW."company_id"
      AND profile_employee_id = NEW."employee_id"
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_job_id IS NULL;
  ELSE
    owner_matches := false;
  END IF;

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
