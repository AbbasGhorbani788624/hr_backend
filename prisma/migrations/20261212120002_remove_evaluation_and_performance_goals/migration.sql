BEGIN;

DELETE FROM permissions
WHERE code IN (
  'evaluation.cycles.read',
  'evaluation.cycles.write',
  'evaluation.assignments.read',
  'evaluation.assignments.write',
  'evaluation.snapshot.capture',
  'goals.definitions.link_operational'
);

ALTER TABLE profile_performance_entries
  DROP COLUMN IF EXISTS goal_id;

DROP TABLE IF EXISTS performance_evaluation_items CASCADE;
DROP TABLE IF EXISTS competency_assessment_items CASCADE;
DROP TABLE IF EXISTS performance_development_plans CASCADE;
DROP TABLE IF EXISTS performance_evaluations CASCADE;
DROP TABLE IF EXISTS competency_assessments CASCADE;
DROP TABLE IF EXISTS evaluation_assignments CASCADE;
DROP TABLE IF EXISTS performance_goal_updates CASCADE;
DROP TABLE IF EXISTS performance_kpis CASCADE;
DROP TABLE IF EXISTS performance_goals CASCADE;
DROP TABLE IF EXISTS evaluation_cycles CASCADE;

DROP FUNCTION IF EXISTS enforce_evaluation_item_position();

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
    SELECT company_id INTO competency_company
    FROM competencies
    WHERE id = NEW.competency_id;
    PERFORM assert_user_company_access(NEW.changed_by, competency_company);
  ELSIF TG_TABLE_NAME = 'workflow_tasks' THEN
    PERFORM assert_user_company_access(NEW.assigned_user_id, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'workflow_task_history' THEN
    PERFORM assert_user_company_access(NEW.changed_by_user_id, NEW.company_id);
    PERFORM assert_same_person(NEW.changed_by_user_id, NEW.changed_by_employee_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TYPE IF EXISTS "EvaluationCategory";
DROP TYPE IF EXISTS "PeriodType";
DROP TYPE IF EXISTS "CycleStatus";
DROP TYPE IF EXISTS "PeerSelectionMode";
DROP TYPE IF EXISTS "EvaluationDirection";
DROP TYPE IF EXISTS "EvaluationAssignmentStatus";
DROP TYPE IF EXISTS "EvaluationFileStatus";
DROP TYPE IF EXISTS "GoalType";
DROP TYPE IF EXISTS "GoalStatus";
DROP TYPE IF EXISTS "MeasurementFrequency";

COMMIT;
