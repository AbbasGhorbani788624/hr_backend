-- Evaluation 360 phase 9: actor/company triggers for evaluation tables

CREATE OR REPLACE FUNCTION enforce_actor_company_access()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  competency_company uuid;
BEGIN
  IF TG_TABLE_NAME = 'files' THEN
    PERFORM assert_user_company_access(NEW.uploaded_by, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'notifications' THEN
    PERFORM assert_user_company_access(NEW.user_id, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'job_analyses' THEN
    PERFORM assert_user_company_access(NEW.analyzed_by, NEW.company_id);
    PERFORM assert_user_company_access(NEW.approved_by, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'employee_competency_history' THEN
    SELECT company_id INTO competency_company FROM competencies WHERE id = NEW.competency_id;
    PERFORM assert_user_company_access(NEW.changed_by, competency_company);
  ELSIF TG_TABLE_NAME = 'workflow_tasks' THEN
    PERFORM assert_user_company_access(NEW.assigned_user_id, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'workflow_task_history' THEN
    PERFORM assert_user_company_access(NEW.changed_by_user_id, NEW.company_id);
    PERFORM assert_same_person(NEW.changed_by_user_id, NEW.changed_by_employee_id);
  ELSIF TG_TABLE_NAME = 'evaluation_cycles' THEN
    IF NEW.created_by IS NOT NULL THEN
      PERFORM assert_user_company_access(NEW.created_by, NEW.company_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'evaluation_form_templates' THEN
    IF NEW.created_by IS NOT NULL THEN
      PERFORM assert_user_company_access(NEW.created_by, NEW.company_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'evaluation_ai_runs' THEN
    PERFORM assert_user_company_access(NEW.requested_by, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'evaluation_goal_revisions' THEN
    PERFORM assert_user_company_access(NEW.created_by, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'evaluation_external_access_grants' THEN
    IF NEW.created_by IS NOT NULL THEN
      PERFORM assert_user_company_access(NEW.created_by, NEW.company_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'evaluation_results' THEN
    IF NEW.published_by IS NOT NULL THEN
      PERFORM assert_user_company_access(NEW.published_by, NEW.company_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS evaluation_cycles_actor_company ON evaluation_cycles;
CREATE TRIGGER evaluation_cycles_actor_company
  BEFORE INSERT OR UPDATE OF created_by, company_id ON evaluation_cycles
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS evaluation_form_templates_actor_company ON evaluation_form_templates;
CREATE TRIGGER evaluation_form_templates_actor_company
  BEFORE INSERT OR UPDATE OF created_by, company_id ON evaluation_form_templates
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS evaluation_ai_runs_actor_company ON evaluation_ai_runs;
CREATE TRIGGER evaluation_ai_runs_actor_company
  BEFORE INSERT OR UPDATE OF requested_by, company_id ON evaluation_ai_runs
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS evaluation_goal_revisions_actor_company ON evaluation_goal_revisions;
CREATE TRIGGER evaluation_goal_revisions_actor_company
  BEFORE INSERT OR UPDATE OF created_by, company_id ON evaluation_goal_revisions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS evaluation_external_access_grants_actor_company ON evaluation_external_access_grants;
CREATE TRIGGER evaluation_external_access_grants_actor_company
  BEFORE INSERT OR UPDATE OF created_by, company_id ON evaluation_external_access_grants
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS evaluation_results_actor_company ON evaluation_results;
CREATE TRIGGER evaluation_results_actor_company
  BEFORE INSERT OR UPDATE OF published_by, company_id ON evaluation_results
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();