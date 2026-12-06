-- HR database constraints that Prisma cannot express.
--
-- The executable copy is prisma/migrations/20261123150000_init/migration.sql.
-- This file is the readable source of that section. Keep the two in sync.
-- Do not run this file again after that migration; it would repeat the work.
--
-- Prerequisites:
--   1. PostgreSQL 15 or newer. NULLS NOT DISTINCT is required.
--   2. The Prisma schema in prisma/schema.prisma has been migrated, so every
--      table and column below already exists. Composite foreign keys are
--      created by that migration. This file does not repeat them.
--   3. Permission to run CREATE EXTENSION btree_gist.
--
-- Safety:
--   * The script does not INSERT, UPDATE, or DELETE application rows.
--   * Preflight checks raise and stop the script when existing rows would
--     violate a new rule. Inspect the commented query named in the error,
--     fix the rows outside this script, then run it again.
--   * The script is one transaction. A failure rolls every change back.
--   * Functions may be replaced. Triggers are dropped and recreated.
--     Constraints and indexes are created only when the name is absent.
--     The script then compares every one of those definitions with
--     pg_get_constraintdef or pg_get_indexdef. A matching name with a
--     different body stops the script.
--
-- Isolation:
--   Capacity and hierarchy triggers are correct under READ COMMITTED, which
--   is PostgreSQL's default and Prisma's default. Each statement inside a
--   PL/pgSQL function takes a fresh snapshot, so the check after a lock sees
--   concurrent commits. Do not run these writes at REPEATABLE READ.
--
-- Job and Position stay independent. Nothing here equates an employee's job
-- with their organizational position.

BEGIN;

DO $$
BEGIN
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer is required';
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION hr_lock_company(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_company_id IS NULL THEN
    RETURN;
  END IF;
  -- Transaction-scoped. Hash collisions only serialize unrelated companies.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text, 0));
END;
$$;

CREATE OR REPLACE FUNCTION hr_lock_named(p_name text)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_name, 0));
END;
$$;

-- Inclusive range. Null end date stays open. An inverted range returns NULL so
-- exclusion indexes do not throw before the date CHECK constraint reports it.
CREATE OR REPLACE FUNCTION hr_assignment_range(p_start date, p_end date)
RETURNS daterange
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT CASE
    WHEN p_start IS NULL THEN NULL
    WHEN p_end IS NOT NULL AND p_end < p_start THEN NULL
    ELSE daterange(p_start, COALESCE(p_end, 'infinity'::date), '[]')
  END;
$$;

CREATE OR REPLACE FUNCTION assert_user_company_access(p_user_id uuid, p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM user_company_roles ucr
    JOIN roles r ON r.id = ucr.role_id
    WHERE ucr.user_id = p_user_id
      AND ucr.company_id IS NULL
      AND r.company_id IS NULL
      AND r.code = 'SUPER_ADMIN'
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM user_company_roles ucr
    WHERE ucr.user_id = p_user_id
      AND ucr.company_id = p_company_id
  ) THEN
    RETURN;
  END IF;

  RAISE EXCEPTION 'user % has no role in company %', p_user_id, p_company_id
    USING ERRCODE = '23514';
END;
$$;

CREATE OR REPLACE FUNCTION assert_same_person(p_user_id uuid, p_employee_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_user_id IS NULL OR p_employee_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM users u
    JOIN employees e ON e.person_id = u.person_id
    WHERE u.id = p_user_id
      AND e.id = p_employee_id
  ) THEN
    RAISE EXCEPTION 'user % and employee % are not the same person', p_user_id, p_employee_id
      USING ERRCODE = '23514';
  END IF;
END;
$$;

-- Peak concurrent PRIMARY + ACTIVE assignments for one position.
-- Date ranges are inclusive. A null end date means open-ended.
-- On the boundary day, a range that ends is released before a range that starts,
-- so adjacent stints (end date D, next start date D+1) do not overlap.
-- p_include_extra adds a not-yet-stored span. p_exclude_id omits the row being updated.
CREATE OR REPLACE FUNCTION position_seat_peak(
  p_position_id uuid,
  p_exclude_id uuid,
  p_extra_start date,
  p_extra_end date,
  p_include_extra boolean
)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  WITH spans AS (
    SELECT a.start_date AS start_date,
           COALESCE(a.end_date, 'infinity'::date) AS end_date
    FROM employee_position_assignments a
    WHERE a.position_id = p_position_id
      AND (p_exclude_id IS NULL OR a.id <> p_exclude_id)
      AND a.deleted_at IS NULL
      AND a.assignment_type = 'PRIMARY'::"AssignmentType"
      AND a.status = 'ACTIVE'::"AssignmentStatus"
    UNION ALL
    SELECT p_extra_start, COALESCE(p_extra_end, 'infinity'::date)
    WHERE p_include_extra
  ),
  events AS (
    SELECT start_date AS d, 1 AS delta FROM spans
    UNION ALL
    SELECT end_date + 1, -1
    FROM spans
    WHERE end_date < 'infinity'::date
  ),
  running AS (
    SELECT sum(delta) OVER (ORDER BY d, delta) AS depth
    FROM events
  )
  SELECT COALESCE(max(depth), 0)::integer FROM running;
$$;

CREATE OR REPLACE FUNCTION preflight_tree_cycle_count(p_table text, p_parent text)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  result bigint;
BEGIN
  EXECUTE format(
    $q$
      WITH RECURSIVE walk AS (
        SELECT id, %1$I AS parent_id, 1 AS depth
        FROM %2$I
        WHERE %1$I IS NOT NULL
        UNION ALL
        SELECT w.id, t.%1$I, w.depth + 1
        FROM walk w
        JOIN %2$I t ON t.id = w.parent_id
        WHERE w.parent_id IS NOT NULL
          AND w.depth < 1000
      )
      SELECT count(*) FROM walk WHERE id = parent_id OR depth >= 1000
    $q$,
    quote_ident(p_parent),
    quote_ident(p_table)
  )
  INTO result;
  RETURN result;
END;
$$;

-- ---------------------------------------------------------------------------
-- FIX 7 and direct self-references: CHECK constraints
-- Diagnostic queries are comments. Run a query only when its preflight raises.
-- ---------------------------------------------------------------------------

-- employees_hire_termination_check
-- SELECT id, hire_date, termination_date
-- FROM employees
-- WHERE termination_date IS NOT NULL
--   AND hire_date IS NOT NULL
--   AND termination_date < hire_date;
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM employees
  WHERE termination_date IS NOT NULL
    AND hire_date IS NOT NULL
    AND termination_date < hire_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employees_hire_termination_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- employees_contract_dates_check
-- SELECT id, contract_start_date, contract_end_date
-- FROM employees
-- WHERE contract_end_date IS NOT NULL
--   AND contract_start_date IS NOT NULL
--   AND contract_end_date < contract_start_date;
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM employees
  WHERE contract_end_date IS NOT NULL
    AND contract_start_date IS NOT NULL
    AND contract_end_date < contract_start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employees_contract_dates_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- employee_educations_dates_check
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM employee_educations
  WHERE end_date IS NOT NULL
    AND start_date IS NOT NULL
    AND end_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_educations_dates_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- employee_experiences_dates_check / current / employment company
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM employee_experiences
  WHERE end_date IS NOT NULL
    AND start_date IS NOT NULL
    AND end_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_experiences_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_experiences
  WHERE is_current AND end_date IS NOT NULL;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_experiences_current_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_experiences
  WHERE experience_type = 'EMPLOYMENT'::"ExperienceType"
    AND (company_name IS NULL OR length(btrim(company_name)) = 0);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_experiences_employment_company_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- employee_job_assignments_dates_check
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM employee_job_assignments
  WHERE end_date IS NOT NULL AND end_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_job_assignments_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_job_assignments
  WHERE status = 'INACTIVE'::"ActiveStatus"
    AND end_date IS NULL;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_job_assignments_inactive_end_date_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- employee_position_assignments dates, ended, allocation
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM employee_position_assignments
  WHERE end_date IS NOT NULL AND end_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_position_assignments_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_position_assignments
  WHERE status = 'ENDED'::"AssignmentStatus" AND end_date IS NULL;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_position_assignments_ended_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_position_assignments
  WHERE status::text = 'CANCELLED'
    AND (
      is_primary
      OR cancellation_reason IS NULL
      OR length(btrim(cancellation_reason)) = 0
      OR cancelled_at IS NULL
      OR cancelled_by_id IS NULL
    );
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_position_assignments_cancelled_metadata_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_position_assignments
  WHERE allocation_percentage IS NOT NULL
    AND (allocation_percentage < 0 OR allocation_percentage > 100);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_position_assignments_allocation_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- position_relations dates and self-link
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM position_relations
  WHERE end_date IS NOT NULL AND end_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight position_relations_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM position_relations
  WHERE parent_position_id = child_position_id;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight position_relations_not_self_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- positions.capacity and requirement allocation / experience
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count FROM positions WHERE capacity < 0;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight positions_capacity_nonnegative_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM position_job_requirements
  WHERE (allocation_percentage IS NOT NULL AND (allocation_percentage < 0 OR allocation_percentage > 100))
     OR (required_experience IS NOT NULL AND required_experience < 0);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight position_job_requirements_bounds_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM jobs
  WHERE minimum_experience IS NOT NULL AND minimum_experience < 0;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight jobs_minimum_experience_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- evaluation, goal, plan, workflow, notification, and session dates
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM evaluation_cycles
  WHERE end_date < start_date
     OR evaluation_end < evaluation_start
     OR (peer_max_count IS NOT NULL AND peer_max_count < 0);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight evaluation_cycles_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM evaluation_assignments
  WHERE completed_at IS NOT NULL AND completed_at < assigned_at;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight evaluation_assignments_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM performance_goals
  WHERE due_date IS NOT NULL
    AND start_date IS NOT NULL
    AND due_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight performance_goals_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM performance_goal_updates
  WHERE progress_percentage IS NOT NULL
    AND (progress_percentage < 0 OR progress_percentage > 100);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight performance_goal_updates_progress_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM performance_evaluations
  WHERE completed_at IS NOT NULL
    AND submitted_at IS NOT NULL
    AND completed_at < submitted_at;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight performance_evaluations_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM performance_development_plans
  WHERE due_date IS NOT NULL
    AND start_date IS NOT NULL
    AND due_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight performance_development_plans_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM competency_development_plans
  WHERE due_date IS NOT NULL
    AND start_date IS NOT NULL
    AND due_date < start_date;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight competency_development_plans_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM workflow_instances
  WHERE (completed_at IS NOT NULL AND completed_at < started_at)
     OR (status = 'COMPLETED'::"WorkflowInstanceStatus" AND completed_at IS NULL)
     OR length(btrim(reference_type)) = 0;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_instances_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM workflow_tasks
  WHERE status = 'COMPLETED'::"WorkflowTaskStatus" AND completed_at IS NULL;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_tasks_completed_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM workflow_tasks
  WHERE assigned_user_id IS NOT NULL AND assigned_employee_id IS NOT NULL;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_tasks_one_assignee_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM workflow_tasks
  WHERE status <> 'PENDING'::"WorkflowTaskStatus"
    AND assigned_user_id IS NULL
    AND assigned_employee_id IS NULL;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_tasks_assignee_required_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM workflow_definitions
  WHERE version < 1;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_definitions_version_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM workflow_steps
  WHERE sequence < 1;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_steps_sequence_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM (
    SELECT workflow_id, sequence
    FROM workflow_steps
    GROUP BY workflow_id, sequence
    HAVING count(*) > 1
  ) duplicated;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_steps sequence unique failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM user_position_scopes
  WHERE scope_type = 'DEPARTMENT'::"PositionScopeType"
    AND department_id IS NULL;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight user_position_scopes_department_required_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM notifications
  WHERE (read_at IS NOT NULL AND read_at < created_at)
     OR (is_read AND read_at IS NULL)
     OR (
       (reference_type IS NULL) <> (reference_id IS NULL)
     )
     OR (reference_type IS NOT NULL AND length(btrim(reference_type)) = 0);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight notifications_reference_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM user_sessions
  WHERE expires_at < created_at
     OR (revoked_at IS NOT NULL AND revoked_at < created_at);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight user_sessions_dates_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM job_analysis_tasks
  WHERE time_percentage IS NOT NULL
    AND (time_percentage < 0 OR time_percentage > 100);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight job_analysis_tasks_time_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM audit_logs
  WHERE length(btrim(entity_type)) = 0;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight audit_logs_entity_type_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM competency_levels
  WHERE level < 1;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight competency_levels_level_min_check failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM competency_levels
  WHERE char_length(title) > 255;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight competency_levels_title_max_length_check failed: % row(s)', conflict_count;
  END IF;
END $$;

-- Direct hierarchy self-references. Indirect cycles are preflighted with the triggers.
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count FROM departments WHERE parent_id = id;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight departments_not_self_check failed: % row(s)', conflict_count;
  END IF;
  SELECT count(*) INTO conflict_count FROM job_families WHERE parent_id = id;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight job_families_not_self_check failed: % row(s)', conflict_count;
  END IF;
  SELECT count(*) INTO conflict_count FROM jobs WHERE parent_job_id = id;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight jobs_not_self_check failed: % row(s)', conflict_count;
  END IF;
  SELECT count(*) INTO conflict_count FROM competency_categories WHERE parent_id = id;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight competency_categories_not_self_check failed: % row(s)', conflict_count;
  END IF;
  SELECT count(*) INTO conflict_count FROM industries WHERE parent_id = id;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight industries_not_self_check failed: % row(s)', conflict_count;
  END IF;
  SELECT count(*) INTO conflict_count FROM performance_goals WHERE parent_goal_id = id;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight performance_goals_not_self_check failed: % row(s)', conflict_count;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_hire_termination_check') THEN
    ALTER TABLE employees
      ADD CONSTRAINT employees_hire_termination_check
      CHECK (
        termination_date IS NULL
        OR hire_date IS NULL
        OR termination_date >= hire_date
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_contract_dates_check') THEN
    ALTER TABLE employees
      ADD CONSTRAINT employees_contract_dates_check
      CHECK (
        contract_end_date IS NULL
        OR contract_start_date IS NULL
        OR contract_end_date >= contract_start_date
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_educations_dates_check') THEN
    ALTER TABLE employee_educations
      ADD CONSTRAINT employee_educations_dates_check
      CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_experiences_dates_check') THEN
    ALTER TABLE employee_experiences
      ADD CONSTRAINT employee_experiences_dates_check
      CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_experiences_current_check') THEN
    ALTER TABLE employee_experiences
      ADD CONSTRAINT employee_experiences_current_check
      CHECK (NOT is_current OR end_date IS NULL);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_experiences_employment_company_check') THEN
    ALTER TABLE employee_experiences
      ADD CONSTRAINT employee_experiences_employment_company_check
      CHECK (
        experience_type <> 'EMPLOYMENT'::"ExperienceType"
        OR (company_name IS NOT NULL AND length(btrim(company_name)) > 0)
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_job_assignments_dates_check') THEN
    ALTER TABLE employee_job_assignments
      ADD CONSTRAINT employee_job_assignments_dates_check
      CHECK (end_date IS NULL OR end_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_job_assignments_inactive_end_date_check') THEN
    ALTER TABLE employee_job_assignments
      ADD CONSTRAINT employee_job_assignments_inactive_end_date_check
      CHECK (status <> 'INACTIVE'::"ActiveStatus" OR end_date IS NOT NULL);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_position_assignments_dates_check') THEN
    ALTER TABLE employee_position_assignments
      ADD CONSTRAINT employee_position_assignments_dates_check
      CHECK (end_date IS NULL OR end_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_position_assignments_ended_check') THEN
    ALTER TABLE employee_position_assignments
      ADD CONSTRAINT employee_position_assignments_ended_check
      CHECK (status <> 'ENDED'::"AssignmentStatus" OR end_date IS NOT NULL);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_position_assignments_allocation_check') THEN
    ALTER TABLE employee_position_assignments
      ADD CONSTRAINT employee_position_assignments_allocation_check
      CHECK (
        allocation_percentage IS NULL
        OR (allocation_percentage >= 0 AND allocation_percentage <= 100)
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'position_relations_dates_check') THEN
    ALTER TABLE position_relations
      ADD CONSTRAINT position_relations_dates_check
      CHECK (end_date IS NULL OR end_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'position_relations_not_self_check') THEN
    ALTER TABLE position_relations
      ADD CONSTRAINT position_relations_not_self_check
      CHECK (parent_position_id <> child_position_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'positions_capacity_nonnegative_check') THEN
    ALTER TABLE positions
      ADD CONSTRAINT positions_capacity_nonnegative_check
      CHECK (capacity >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'position_job_requirements_allocation_check') THEN
    ALTER TABLE position_job_requirements
      ADD CONSTRAINT position_job_requirements_allocation_check
      CHECK (
        allocation_percentage IS NULL
        OR (allocation_percentage >= 0 AND allocation_percentage <= 100)
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'position_job_requirements_experience_check') THEN
    ALTER TABLE position_job_requirements
      ADD CONSTRAINT position_job_requirements_experience_check
      CHECK (required_experience IS NULL OR required_experience >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_minimum_experience_check') THEN
    ALTER TABLE jobs
      ADD CONSTRAINT jobs_minimum_experience_check
      CHECK (minimum_experience IS NULL OR minimum_experience >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evaluation_cycles_period_check') THEN
    ALTER TABLE evaluation_cycles
      ADD CONSTRAINT evaluation_cycles_period_check
      CHECK (end_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evaluation_cycles_window_check') THEN
    ALTER TABLE evaluation_cycles
      ADD CONSTRAINT evaluation_cycles_window_check
      CHECK (evaluation_end >= evaluation_start);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evaluation_cycles_peer_count_check') THEN
    ALTER TABLE evaluation_cycles
      ADD CONSTRAINT evaluation_cycles_peer_count_check
      CHECK (peer_max_count IS NULL OR peer_max_count >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evaluation_assignments_dates_check') THEN
    ALTER TABLE evaluation_assignments
      ADD CONSTRAINT evaluation_assignments_dates_check
      CHECK (completed_at IS NULL OR completed_at >= assigned_at);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'performance_goals_dates_check') THEN
    ALTER TABLE performance_goals
      ADD CONSTRAINT performance_goals_dates_check
      CHECK (due_date IS NULL OR start_date IS NULL OR due_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'performance_goal_updates_progress_check') THEN
    ALTER TABLE performance_goal_updates
      ADD CONSTRAINT performance_goal_updates_progress_check
      CHECK (
        progress_percentage IS NULL
        OR (progress_percentage >= 0 AND progress_percentage <= 100)
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'performance_evaluations_dates_check') THEN
    ALTER TABLE performance_evaluations
      ADD CONSTRAINT performance_evaluations_dates_check
      CHECK (
        completed_at IS NULL
        OR submitted_at IS NULL
        OR completed_at >= submitted_at
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'performance_development_plans_dates_check') THEN
    ALTER TABLE performance_development_plans
      ADD CONSTRAINT performance_development_plans_dates_check
      CHECK (due_date IS NULL OR start_date IS NULL OR due_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competency_development_plans_dates_check') THEN
    ALTER TABLE competency_development_plans
      ADD CONSTRAINT competency_development_plans_dates_check
      CHECK (due_date IS NULL OR start_date IS NULL OR due_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_instances_dates_check') THEN
    ALTER TABLE workflow_instances
      ADD CONSTRAINT workflow_instances_dates_check
      CHECK (completed_at IS NULL OR completed_at >= started_at);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_instances_completed_check') THEN
    ALTER TABLE workflow_instances
      ADD CONSTRAINT workflow_instances_completed_check
      CHECK (status <> 'COMPLETED'::"WorkflowInstanceStatus" OR completed_at IS NOT NULL);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_instances_reference_type_check') THEN
    ALTER TABLE workflow_instances
      ADD CONSTRAINT workflow_instances_reference_type_check
      CHECK (length(btrim(reference_type)) > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_tasks_completed_check') THEN
    ALTER TABLE workflow_tasks
      ADD CONSTRAINT workflow_tasks_completed_check
      CHECK (status <> 'COMPLETED'::"WorkflowTaskStatus" OR completed_at IS NOT NULL);
  END IF;

  -- A task has a user assignee or an employee assignee, not both.
  -- Pending tasks may still be unassigned. Started work needs one assignee.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_tasks_one_assignee_check') THEN
    ALTER TABLE workflow_tasks
      ADD CONSTRAINT workflow_tasks_one_assignee_check
      CHECK (assigned_user_id IS NULL OR assigned_employee_id IS NULL);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_tasks_assignee_required_check') THEN
    ALTER TABLE workflow_tasks
      ADD CONSTRAINT workflow_tasks_assignee_required_check
      CHECK (
        status = 'PENDING'::"WorkflowTaskStatus"
        OR assigned_user_id IS NOT NULL
        OR assigned_employee_id IS NOT NULL
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_definitions_version_check') THEN
    ALTER TABLE workflow_definitions
      ADD CONSTRAINT workflow_definitions_version_check
      CHECK (version >= 1);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflow_steps_sequence_check') THEN
    ALTER TABLE workflow_steps
      ADD CONSTRAINT workflow_steps_sequence_check
      CHECK (sequence >= 1);
  END IF;

  -- Prisma creates this as a unique index with this name. Do not add a second one.
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class
    WHERE relname = 'workflow_steps_workflow_id_sequence_key'
  ) THEN
    ALTER TABLE workflow_steps
      ADD CONSTRAINT workflow_steps_workflow_id_sequence_key
      UNIQUE (workflow_id, sequence);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_position_scopes_department_required_check') THEN
    ALTER TABLE user_position_scopes
      ADD CONSTRAINT user_position_scopes_department_required_check
      CHECK (
        scope_type <> 'DEPARTMENT'::"PositionScopeType"
        OR department_id IS NOT NULL
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_read_at_check') THEN
    ALTER TABLE notifications
      ADD CONSTRAINT notifications_read_at_check
      CHECK (read_at IS NULL OR read_at >= created_at);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_read_flag_check') THEN
    ALTER TABLE notifications
      ADD CONSTRAINT notifications_read_flag_check
      CHECK (NOT is_read OR read_at IS NOT NULL);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_reference_pair_check') THEN
    ALTER TABLE notifications
      ADD CONSTRAINT notifications_reference_pair_check
      CHECK (
        (
          reference_type IS NULL
          AND reference_id IS NULL
        )
        OR (
          reference_type IS NOT NULL
          AND reference_id IS NOT NULL
          AND length(btrim(reference_type)) > 0
        )
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_sessions_dates_check') THEN
    ALTER TABLE user_sessions
      ADD CONSTRAINT user_sessions_dates_check
      CHECK (
        expires_at >= created_at
        AND (revoked_at IS NULL OR revoked_at >= created_at)
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_analysis_tasks_time_check') THEN
    ALTER TABLE job_analysis_tasks
      ADD CONSTRAINT job_analysis_tasks_time_check
      CHECK (
        time_percentage IS NULL
        OR (time_percentage >= 0 AND time_percentage <= 100)
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_entity_type_check') THEN
    ALTER TABLE audit_logs
      ADD CONSTRAINT audit_logs_entity_type_check
      CHECK (length(btrim(entity_type)) > 0);
  END IF;

  -- Phase 2: versioned entity profiles (tables created by Prisma migration)
  IF to_regclass('public.entity_profiles') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'entity_profiles_version_check') THEN
    ALTER TABLE entity_profiles
      ADD CONSTRAINT entity_profiles_version_check
      CHECK (version >= 1);
  END IF;

  IF to_regclass('public.entity_profiles') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'entity_profiles_effective_dates_check') THEN
    ALTER TABLE entity_profiles
      ADD CONSTRAINT entity_profiles_effective_dates_check
      CHECK (
        effective_to IS NULL
        OR effective_from IS NULL
        OR effective_to >= effective_from
      );
  END IF;

  IF to_regclass('public.entity_profiles') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'entity_profiles_owner_check') THEN
    ALTER TABLE entity_profiles
      ADD CONSTRAINT entity_profiles_owner_check
      CHECK (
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
  END IF;

  IF to_regclass('public.ai_runs') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_runs_owner_check') THEN
    ALTER TABLE ai_runs
      ADD CONSTRAINT ai_runs_owner_check
      CHECK (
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
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'departments_not_self_check') THEN
    ALTER TABLE departments
      ADD CONSTRAINT departments_not_self_check
      CHECK (parent_id IS NULL OR parent_id <> id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_families_not_self_check') THEN
    ALTER TABLE job_families
      ADD CONSTRAINT job_families_not_self_check
      CHECK (parent_id IS NULL OR parent_id <> id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_not_self_check') THEN
    ALTER TABLE jobs
      ADD CONSTRAINT jobs_not_self_check
      CHECK (parent_job_id IS NULL OR parent_job_id <> id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competency_categories_not_self_check') THEN
    ALTER TABLE competency_categories
      ADD CONSTRAINT competency_categories_not_self_check
      CHECK (parent_id IS NULL OR parent_id <> id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competency_levels_level_min_check') THEN
    ALTER TABLE competency_levels
      ADD CONSTRAINT competency_levels_level_min_check
      CHECK (level >= 1);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'competency_levels_title_max_length_check') THEN
    ALTER TABLE competency_levels
      ADD CONSTRAINT competency_levels_title_max_length_check
      CHECK (char_length(title) <= 255);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'industries_not_self_check') THEN
    ALTER TABLE industries
      ADD CONSTRAINT industries_not_self_check
      CHECK (parent_id IS NULL OR parent_id <> id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'performance_goals_not_self_check') THEN
    ALTER TABLE performance_goals
      ADD CONSTRAINT performance_goals_not_self_check
      CHECK (parent_goal_id IS NULL OR parent_goal_id <> id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- FIX 3 and FIX 5: exclusion constraints
-- Ranges are inclusive. Null end dates are open-ended ('infinity').
-- Non-primary, temporary, project, inactive, and suspended rows are not all
-- treated the same. Read each WHERE clause. Do not add an exclusion that
-- makes job assignments equal position assignments.
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM employee_job_assignments a
  JOIN employee_job_assignments b
    ON a.employee_id = b.employee_id
   AND a.id < b.id
   AND a.is_primary
   AND b.is_primary
   AND a.status = 'ACTIVE'::"ActiveStatus"
   AND b.status = 'ACTIVE'::"ActiveStatus"
   AND hr_assignment_range(a.start_date, a.end_date)
       && hr_assignment_range(b.start_date, b.end_date);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_job_assignments_no_overlapping_primary failed: % pair(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_job_assignments a
  JOIN employee_job_assignments b
    ON a.employee_id = b.employee_id
   AND a.job_id = b.job_id
   AND a.id < b.id
   AND a.status = 'ACTIVE'::"ActiveStatus"
   AND b.status = 'ACTIVE'::"ActiveStatus"
   AND hr_assignment_range(a.start_date, a.end_date)
       && hr_assignment_range(b.start_date, b.end_date);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_job_assignments_no_overlapping_same_job failed: % pair(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_position_assignments a
  JOIN employee_position_assignments b
    ON a.employee_id = b.employee_id
   AND a.id < b.id
   AND a.is_primary
   AND b.is_primary
   AND a.status IN ('ACTIVE'::"AssignmentStatus", 'ENDED'::"AssignmentStatus")
   AND b.status IN ('ACTIVE'::"AssignmentStatus", 'ENDED'::"AssignmentStatus")
   AND a.deleted_at IS NULL
   AND b.deleted_at IS NULL
   AND hr_assignment_range(a.start_date, a.end_date)
       && hr_assignment_range(b.start_date, b.end_date);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_position_assignments_no_overlapping_primary failed: % pair(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM employee_position_assignments a
  JOIN employee_position_assignments b
    ON a.employee_id = b.employee_id
   AND a.position_id = b.position_id
   AND a.id < b.id
   AND a.status IN ('ACTIVE'::"AssignmentStatus", 'ENDED'::"AssignmentStatus")
   AND b.status IN ('ACTIVE'::"AssignmentStatus", 'ENDED'::"AssignmentStatus")
   AND a.deleted_at IS NULL
   AND b.deleted_at IS NULL
   AND hr_assignment_range(a.start_date, a.end_date)
       && hr_assignment_range(b.start_date, b.end_date);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight employee_position_assignments_no_overlapping_same_position failed: % pair(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM position_relations a
  JOIN position_relations b
    ON a.child_position_id = b.child_position_id
   AND a.id < b.id
   AND a.is_primary
   AND b.is_primary
   AND a.relation_type = 'MANAGERIAL'::"PositionRelationType"
   AND b.relation_type = 'MANAGERIAL'::"PositionRelationType"
   AND a.status = 'ACTIVE'::"ActiveStatus"
   AND b.status = 'ACTIVE'::"ActiveStatus"
   AND hr_assignment_range(a.start_date, a.end_date)
       && hr_assignment_range(b.start_date, b.end_date);
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight position_relations_no_overlapping_primary_manager failed: % pair(s)', conflict_count;
  END IF;
END $$;

DO $$
BEGIN
  -- One active primary job per employee. Secondary jobs may overlap.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_job_assignments_no_overlapping_primary') THEN
    ALTER TABLE employee_job_assignments
      ADD CONSTRAINT employee_job_assignments_no_overlapping_primary
      EXCLUDE USING gist (
        employee_id WITH =,
        hr_assignment_range(start_date, end_date) WITH &&
      )
      WHERE (
        is_primary
        AND status = 'ACTIVE'::"ActiveStatus"
      );
  END IF;

  -- One active stint per employee and job. Historical non-overlapping rows remain valid.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_job_assignments_no_overlapping_same_job') THEN
    ALTER TABLE employee_job_assignments
      ADD CONSTRAINT employee_job_assignments_no_overlapping_same_job
      EXCLUDE USING gist (
        employee_id WITH =,
        job_id WITH =,
        hr_assignment_range(start_date, end_date) WITH &&
      )
      WHERE (status = 'ACTIVE'::"ActiveStatus");
  END IF;

  -- One primary position stint per employee. TEMPORARY and PROJECT rows with
  -- is_primary = false may overlap a primary stint on another position.
  -- SUSPENDED rows do not participate. ENDED rows do, and must have an end date.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_position_assignments_no_overlapping_primary') THEN
    ALTER TABLE employee_position_assignments
      ADD CONSTRAINT employee_position_assignments_no_overlapping_primary
      EXCLUDE USING gist (
        employee_id WITH =,
        hr_assignment_range(start_date, end_date) WITH &&
      )
      WHERE (
        is_primary
        AND status IN ('ACTIVE'::"AssignmentStatus", 'ENDED'::"AssignmentStatus")
        AND deleted_at IS NULL
      );
  END IF;

  -- One stint per employee and position, of any assignment type.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_position_assignments_no_overlapping_same_position') THEN
    ALTER TABLE employee_position_assignments
      ADD CONSTRAINT employee_position_assignments_no_overlapping_same_position
      EXCLUDE USING gist (
        employee_id WITH =,
        position_id WITH =,
        hr_assignment_range(start_date, end_date) WITH &&
      )
      WHERE (
        status IN ('ACTIVE'::"AssignmentStatus", 'ENDED'::"AssignmentStatus")
        AND deleted_at IS NULL
      );
  END IF;

  -- One active primary managerial parent per child position.
  -- Reporting, supervisory, and non-primary managerial rows may overlap.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'position_relations_no_overlapping_primary_manager') THEN
    ALTER TABLE position_relations
      ADD CONSTRAINT position_relations_no_overlapping_primary_manager
      EXCLUDE USING gist (
        child_position_id WITH =,
        hr_assignment_range(start_date, end_date) WITH &&
      )
      WHERE (
        is_primary
        AND relation_type = 'MANAGERIAL'::"PositionRelationType"
        AND status = 'ACTIVE'::"ActiveStatus"
      );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- FIX 8: partial unique indexes
-- Prisma unique constraints treat NULL as distinct. These indexes close that gap.
-- ---------------------------------------------------------------------------

-- SELECT cycle_id, employee_id, count(*)
-- FROM performance_evaluations
-- WHERE position_assignment_id IS NULL
-- GROUP BY cycle_id, employee_id
-- HAVING count(*) > 1;
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count FROM (
    SELECT 1
    FROM performance_evaluations
    WHERE position_assignment_id IS NULL
    GROUP BY cycle_id, employee_id
    HAVING count(*) > 1
  ) s;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight performance_evaluations_null_position_key failed: % group(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count FROM (
    SELECT 1
    FROM competency_assessments
    WHERE position_assignment_id IS NULL
    GROUP BY cycle_id, employee_id
    HAVING count(*) > 1
  ) s;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight competency_assessments_null_position_key failed: % group(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count FROM (
    SELECT 1
    FROM evaluation_assignments
    WHERE evaluator_position_assignment_id IS NULL
      AND evaluatee_position_assignment_id IS NULL
    GROUP BY cycle_id, evaluator_employee_id, evaluatee_employee_id, evaluation_direction
    HAVING count(*) > 1
  ) s;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight evaluation_assignments_no_position_key failed: % group(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count FROM (
    SELECT 1
    FROM evaluation_assignments
    WHERE evaluator_position_assignment_id IS NULL
      AND evaluatee_position_assignment_id IS NOT NULL
    GROUP BY cycle_id, evaluator_employee_id, evaluatee_employee_id, evaluation_direction, evaluatee_position_assignment_id
    HAVING count(*) > 1
  ) s;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight evaluation_assignments_evaluatee_position_only_key failed: % group(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count FROM (
    SELECT 1
    FROM evaluation_assignments
    WHERE evaluator_position_assignment_id IS NOT NULL
      AND evaluatee_position_assignment_id IS NULL
    GROUP BY cycle_id, evaluator_employee_id, evaluatee_employee_id, evaluation_direction, evaluator_position_assignment_id
    HAVING count(*) > 1
  ) s;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight evaluation_assignments_evaluator_position_only_key failed: % group(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count FROM (
    SELECT 1
    FROM roles
    WHERE company_id IS NULL
    GROUP BY code
    HAVING count(*) > 1
  ) s;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight roles_system_code_key failed: % group(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count FROM (
    SELECT 1
    FROM user_company_roles
    WHERE company_id IS NULL
    GROUP BY user_id, role_id
    HAVING count(*) > 1
  ) s;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight user_company_roles_global_assignment_key failed: % group(s)', conflict_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS performance_evaluations_null_position_key
  ON performance_evaluations (cycle_id, employee_id)
  WHERE position_assignment_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS competency_assessments_null_position_key
  ON competency_assessments (cycle_id, employee_id)
  WHERE position_assignment_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS evaluation_assignments_no_position_key
  ON evaluation_assignments (cycle_id, evaluator_employee_id, evaluatee_employee_id, evaluation_direction)
  WHERE evaluator_position_assignment_id IS NULL
    AND evaluatee_position_assignment_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS evaluation_assignments_evaluatee_position_only_key
  ON evaluation_assignments (
    cycle_id,
    evaluator_employee_id,
    evaluatee_employee_id,
    evaluation_direction,
    evaluatee_position_assignment_id
  )
  WHERE evaluator_position_assignment_id IS NULL
    AND evaluatee_position_assignment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS evaluation_assignments_evaluator_position_only_key
  ON evaluation_assignments (
    cycle_id,
    evaluator_employee_id,
    evaluatee_employee_id,
    evaluation_direction,
    evaluator_position_assignment_id
  )
  WHERE evaluator_position_assignment_id IS NOT NULL
    AND evaluatee_position_assignment_id IS NULL;

-- Phase 7.1: one operational goal per definition per employee per cycle (bootstrap idempotency).
CREATE UNIQUE INDEX IF NOT EXISTS performance_goals_cycle_employee_definition_key
  ON performance_goals (company_id, cycle_id, employee_id, goal_definition_id)
  WHERE goal_definition_id IS NOT NULL;

-- Phase 2: versioned entity profiles (tables from Prisma migration 20261203120000).
DROP INDEX IF EXISTS entity_profiles_owner_version_key;
CREATE UNIQUE INDEX IF NOT EXISTS entity_profiles_owner_source_version_key
  ON entity_profiles (
    company_id,
    scope,
    department_id,
    position_id,
    job_id,
    employee_id,
    content_source,
    version
  )
  NULLS NOT DISTINCT;

CREATE UNIQUE INDEX IF NOT EXISTS ai_runs_idempotency_key
  ON ai_runs (company_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

DROP INDEX IF EXISTS entity_profiles_active_company_key;
DROP INDEX IF EXISTS entity_profiles_active_department_key;
DROP INDEX IF EXISTS entity_profiles_active_position_key;
DROP INDEX IF EXISTS entity_profiles_active_job_key;
DROP INDEX IF EXISTS entity_profiles_active_employee_key;

CREATE UNIQUE INDEX IF NOT EXISTS entity_profiles_active_company_source_key
  ON entity_profiles (company_id, content_source)
  WHERE scope = 'COMPANY' AND status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS entity_profiles_active_department_source_key
  ON entity_profiles (company_id, department_id, content_source)
  WHERE scope = 'DEPARTMENT' AND status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS entity_profiles_active_position_source_key
  ON entity_profiles (company_id, position_id, content_source)
  WHERE scope = 'POSITION' AND status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS entity_profiles_active_job_source_key
  ON entity_profiles (company_id, job_id, content_source)
  WHERE scope = 'JOB' AND status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS entity_profiles_active_employee_source_key
  ON entity_profiles (company_id, employee_id, content_source)
  WHERE scope = 'EMPLOYEE' AND status = 'ACTIVE';

-- Phase 5: department manager position placement (BUSINESS_RULES §2.3 / §9).
CREATE OR REPLACE FUNCTION enforce_department_manager_position()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  position_department uuid;
  parent_manager uuid;
BEGIN
  IF NEW.manager_position_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT department_id INTO position_department
  FROM positions
  WHERE id = NEW.manager_position_id
    AND company_id = NEW.company_id;

  IF position_department IS NOT DISTINCT FROM NEW.id THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT manager_position_id INTO parent_manager
    FROM departments
    WHERE id = NEW.parent_id
      AND company_id = NEW.company_id;

    IF parent_manager IS NOT DISTINCT FROM NEW.manager_position_id THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'manager position % is not in department % or parent manager seat',
    NEW.manager_position_id, NEW.id
    USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS departments_manager_position_integrity ON departments;
CREATE TRIGGER departments_manager_position_integrity
  BEFORE INSERT OR UPDATE OF manager_position_id, parent_id, company_id ON departments
  FOR EACH ROW
  EXECUTE FUNCTION enforce_department_manager_position();

-- One ACTIVE versioned line per owner, competency, and source.
DROP INDEX IF EXISTS job_competencies_active_per_owner_key;
DROP INDEX IF EXISTS position_competencies_active_per_owner_key;
DROP INDEX IF EXISTS company_competencies_active_per_owner_key;
DROP INDEX IF EXISTS department_competencies_active_per_owner_key;
DROP INDEX IF EXISTS person_competencies_active_per_owner_key;

CREATE UNIQUE INDEX IF NOT EXISTS job_competencies_active_per_owner_source_key
  ON job_competencies (company_id, job_id, competency_id, source)
  WHERE status = 'ACTIVE' AND profile_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS position_competencies_active_per_owner_source_key
  ON position_competencies (company_id, position_id, competency_id, source)
  WHERE status = 'ACTIVE' AND profile_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS company_competencies_active_per_owner_source_key
  ON company_competencies (company_id, competency_id, source)
  WHERE status = 'ACTIVE' AND profile_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS department_competencies_active_per_owner_source_key
  ON department_competencies (company_id, department_id, competency_id, source)
  WHERE status = 'ACTIVE' AND profile_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS person_competencies_active_per_owner_source_key
  ON person_competencies (company_id, employee_id, competency_id, source)
  WHERE status = 'ACTIVE' AND profile_id IS NOT NULL;

-- A profile version and its competency lines must have the same owner and source.
CREATE OR REPLACE FUNCTION enforce_competency_profile_source_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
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
  IF NEW.source = 'AI' AND NEW.profile_id IS NULL THEN
    RAISE EXCEPTION 'AI competency line must reference an AI profile'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.profile_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT scope, company_id, content_source, department_id,
         position_id, job_id, employee_id
  INTO profile_scope, profile_company_id, profile_source, profile_department_id,
       profile_position_id, profile_job_id, profile_employee_id
  FROM entity_profiles
  WHERE id = NEW.profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'entity profile not found for competency line'
      USING ERRCODE = '23503';
  END IF;

  IF TG_TABLE_NAME = 'company_competencies' THEN
    owner_matches :=
      profile_scope = 'COMPANY'
      AND profile_company_id = NEW.company_id
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_job_id IS NULL AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'department_competencies' THEN
    owner_matches :=
      profile_scope = 'DEPARTMENT'
      AND profile_company_id = NEW.company_id
      AND profile_department_id = NEW.department_id
      AND profile_position_id IS NULL AND profile_job_id IS NULL
      AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'position_competencies' THEN
    owner_matches :=
      profile_scope = 'POSITION'
      AND profile_company_id = NEW.company_id
      AND profile_position_id = NEW.position_id
      AND profile_department_id IS NULL AND profile_job_id IS NULL
      AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'job_competencies' THEN
    owner_matches :=
      profile_scope = 'JOB'
      AND profile_company_id = NEW.company_id
      AND profile_job_id = NEW.job_id
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_employee_id IS NULL;
  ELSIF TG_TABLE_NAME = 'person_competencies' THEN
    owner_matches :=
      profile_scope = 'EMPLOYEE'
      AND profile_company_id = NEW.company_id
      AND profile_employee_id = NEW.employee_id
      AND profile_department_id IS NULL AND profile_position_id IS NULL
      AND profile_job_id IS NULL;
  ELSE
    owner_matches := false;
  END IF;

  IF NOT owner_matches OR profile_source <> NEW.source THEN
    RAISE EXCEPTION 'competency line source or owner does not match entity profile'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.source = 'AI' AND NEW.ai_run_id IS NULL THEN
    RAISE EXCEPTION 'AI competency line must reference an AI run'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.source = 'AI' THEN
    SELECT company_id, scope, department_id, position_id, job_id,
           employee_id, entity_profile_id, target_section, status
    INTO run_company_id, run_scope, run_department_id, run_position_id,
         run_job_id, run_employee_id, run_profile_id, run_target_section,
         run_status
    FROM ai_runs
    WHERE id = NEW.ai_run_id;

    IF NOT FOUND
       OR run_company_id <> NEW.company_id
       OR run_scope <> profile_scope
       OR run_department_id IS DISTINCT FROM profile_department_id
       OR run_position_id IS DISTINCT FROM profile_position_id
       OR run_job_id IS DISTINCT FROM profile_job_id
       OR run_employee_id IS DISTINCT FROM profile_employee_id
       OR (run_profile_id IS NOT NULL AND run_profile_id <> NEW.profile_id)
       OR run_target_section <> 'COMPETENCY'
       OR run_status NOT IN ('APPROVED', 'APPLIED') THEN
      RAISE EXCEPTION 'AI competency line must reference an approved matching AI run'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.source = 'MANAGER' AND NEW.ai_run_id IS NOT NULL THEN
    RAISE EXCEPTION 'manager competency line cannot reference an AI run'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS company_competencies_profile_source_owner ON company_competencies;
CREATE TRIGGER company_competencies_profile_source_owner
  BEFORE INSERT OR UPDATE OF company_id, profile_id, source, ai_run_id ON company_competencies
  FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

DROP TRIGGER IF EXISTS department_competencies_profile_source_owner ON department_competencies;
CREATE TRIGGER department_competencies_profile_source_owner
  BEFORE INSERT OR UPDATE OF company_id, department_id, profile_id, source, ai_run_id
  ON department_competencies
  FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

DROP TRIGGER IF EXISTS position_competencies_profile_source_owner ON position_competencies;
CREATE TRIGGER position_competencies_profile_source_owner
  BEFORE INSERT OR UPDATE OF company_id, position_id, profile_id, source, ai_run_id
  ON position_competencies
  FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

DROP TRIGGER IF EXISTS job_competencies_profile_source_owner ON job_competencies;
CREATE TRIGGER job_competencies_profile_source_owner
  BEFORE INSERT OR UPDATE OF company_id, job_id, profile_id, source, ai_run_id
  ON job_competencies
  FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

DROP TRIGGER IF EXISTS person_competencies_profile_source_owner ON person_competencies;
CREATE TRIGGER person_competencies_profile_source_owner
  BEFORE INSERT OR UPDATE OF company_id, employee_id, profile_id, source, ai_run_id
  ON person_competencies
  FOR EACH ROW EXECUTE FUNCTION enforce_competency_profile_source_owner();

CREATE OR REPLACE FUNCTION enforce_ai_run_profile_source_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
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
  IF NEW.entity_profile_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT scope, company_id, content_source, department_id,
         position_id, job_id, employee_id
  INTO profile_scope, profile_company_id, profile_source, profile_department_id,
       profile_position_id, profile_job_id, profile_employee_id
  FROM entity_profiles
  WHERE id = NEW.entity_profile_id;

  IF NOT FOUND
     OR profile_source <> 'AI'
     OR NEW.company_id <> profile_company_id
     OR NEW.scope <> profile_scope
     OR NEW.department_id IS DISTINCT FROM profile_department_id
     OR NEW.position_id IS DISTINCT FROM profile_position_id
     OR NEW.job_id IS DISTINCT FROM profile_job_id
     OR NEW.employee_id IS DISTINCT FROM profile_employee_id THEN
    RAISE EXCEPTION 'AI run must reference a matching AI-owned profile'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ai_runs_profile_source_owner ON ai_runs;
CREATE TRIGGER ai_runs_profile_source_owner
  BEFORE INSERT OR UPDATE OF company_id, scope, department_id, position_id,
    job_id, employee_id, entity_profile_id
  ON ai_runs
  FOR EACH ROW EXECUTE FUNCTION enforce_ai_run_profile_source_owner();

CREATE OR REPLACE FUNCTION enforce_manager_goal_profile_source()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  profile_company_id uuid;
  profile_source "EntityProfileContentSource";
BEGIN
  SELECT company_id, content_source
  INTO profile_company_id, profile_source
  FROM entity_profiles
  WHERE id = NEW.profile_id;

  IF NOT FOUND
     OR profile_company_id <> NEW.company_id
     OR profile_source <> 'MANAGER'
     OR NEW.source <> 'MANAGER' THEN
    RAISE EXCEPTION 'performance goal must belong to a manager-owned profile'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS performance_goal_definitions_manager_profile_source
  ON performance_goal_definitions;
CREATE TRIGGER performance_goal_definitions_manager_profile_source
  BEFORE INSERT OR UPDATE OF company_id, profile_id, source
  ON performance_goal_definitions
  FOR EACH ROW EXECUTE FUNCTION enforce_manager_goal_profile_source();

-- Phase 3: anti-cycle on explicit goal definition alignments.
CREATE OR REPLACE FUNCTION prevent_goal_alignment_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  cycle_found boolean;
BEGIN
  IF NEW.from_definition_id = NEW.to_definition_id THEN
    RAISE EXCEPTION 'goal alignment cannot reference itself'
      USING ERRCODE = '23514';
  END IF;

  PERFORM hr_lock_company(NEW.company_id);

  WITH RECURSIVE walk AS (
    SELECT NEW.to_definition_id AS current_id
    UNION ALL
    SELECT g.to_definition_id
    FROM goal_alignments g
    INNER JOIN walk w ON g.from_definition_id = w.current_id
    WHERE g.company_id = NEW.company_id
      AND (TG_OP = 'INSERT' OR g.id IS DISTINCT FROM NEW.id)
  )
  SELECT EXISTS (
    SELECT 1 FROM walk WHERE current_id = NEW.from_definition_id
  )
  INTO cycle_found;

  IF cycle_found THEN
    RAISE EXCEPTION 'goal alignment cycle detected in goal_alignments'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.goal_alignments') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_trigger WHERE tgname = 'goal_alignments_prevent_cycle'
     ) THEN
    CREATE TRIGGER goal_alignments_prevent_cycle
      BEFORE INSERT OR UPDATE OF from_definition_id, to_definition_id, company_id
      ON goal_alignments
      FOR EACH ROW
      EXECUTE FUNCTION prevent_goal_alignment_cycle();
  END IF;

  IF to_regclass('public.goal_alignments') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint WHERE conname = 'goal_alignments_distinct_ends_check'
     ) THEN
    ALTER TABLE goal_alignments
      ADD CONSTRAINT goal_alignments_distinct_ends_check
      CHECK (from_definition_id <> to_definition_id);
  END IF;
END $$;

-- System role codes are unique when company_id is null.
-- The table unique (company_id, code) cannot do that, because NULL companies are distinct.
CREATE UNIQUE INDEX IF NOT EXISTS roles_system_code_key
  ON roles (code)
  WHERE company_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS user_company_roles_global_assignment_key
  ON user_company_roles (user_id, role_id)
  WHERE company_id IS NULL;

-- Lookup indexes. The exclusion constraints already build GiST indexes for
-- overlap checks. These btree indexes serve equality and range lookups.
CREATE INDEX IF NOT EXISTS employee_position_assignments_active_primary_idx
  ON employee_position_assignments (position_id, start_date, end_date)
  WHERE status = 'ACTIVE'::"AssignmentStatus"
    AND deleted_at IS NULL
    AND assignment_type = 'PRIMARY'::"AssignmentType";

CREATE INDEX IF NOT EXISTS employee_job_assignments_active_primary_idx
  ON employee_job_assignments (employee_id, start_date, end_date)
  WHERE status = 'ACTIVE'::"ActiveStatus"
    AND is_primary;

CREATE INDEX IF NOT EXISTS position_relations_active_primary_manager_idx
  ON position_relations (child_position_id, start_date, end_date)
  WHERE status = 'ACTIVE'::"ActiveStatus"
    AND is_primary
    AND relation_type = 'MANAGERIAL'::"PositionRelationType";

CREATE INDEX IF NOT EXISTS workflow_tasks_open_user_idx
  ON workflow_tasks (assigned_user_id, due_date)
  WHERE assigned_user_id IS NOT NULL
    AND status IN ('PENDING'::"WorkflowTaskStatus", 'IN_PROGRESS'::"WorkflowTaskStatus");

CREATE INDEX IF NOT EXISTS workflow_tasks_open_employee_idx
  ON workflow_tasks (assigned_employee_id, due_date)
  WHERE assigned_employee_id IS NOT NULL
    AND status IN ('PENDING'::"WorkflowTaskStatus", 'IN_PROGRESS'::"WorkflowTaskStatus");

-- ---------------------------------------------------------------------------
-- FIX 4: hierarchy cycles
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_tree_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  parent_column text := TG_ARGV[0];
  company_column text := CASE WHEN TG_NARGS > 1 THEN NULLIF(TG_ARGV[1], '') ELSE NULL END;
  new_parent uuid;
  new_company uuid;
  old_company uuid;
  cycle_found boolean;
  depth_hit boolean;
BEGIN
  EXECUTE format('SELECT ($1).%I::uuid', parent_column) INTO new_parent USING NEW;
  IF new_parent IS NULL THEN
    RETURN NEW;
  END IF;
  IF new_parent = NEW.id THEN
    RAISE EXCEPTION '% row cannot reference itself', TG_TABLE_NAME
      USING ERRCODE = '23514';
  END IF;

  IF company_column IS NOT NULL THEN
    EXECUTE format('SELECT ($1).%I::uuid', company_column) INTO new_company USING NEW;
    IF TG_OP = 'UPDATE' THEN
      EXECUTE format('SELECT ($1).%I::uuid', company_column) INTO old_company USING OLD;
    END IF;
    -- Lock every company whose tree this statement reads or writes.
    -- Uuid order avoids a deadlock when two companies are exchanged.
    IF old_company IS NOT NULL AND old_company IS DISTINCT FROM new_company THEN
      IF old_company < new_company THEN
        PERFORM hr_lock_company(old_company);
        PERFORM hr_lock_company(new_company);
      ELSE
        PERFORM hr_lock_company(new_company);
        PERFORM hr_lock_company(old_company);
      END IF;
    ELSE
      PERFORM hr_lock_company(new_company);
    END IF;
  ELSE
    PERFORM hr_lock_named('industries-hierarchy');
  END IF;

  EXECUTE format(
    $q$
      WITH RECURSIVE walk AS (
        SELECT id, %1$I AS parent_id, 1 AS depth
        FROM %2$I
        WHERE id = $1
        UNION ALL
        SELECT t.id, t.%1$I, w.depth + 1
        FROM %2$I t
        JOIN walk w ON t.id = w.parent_id
        WHERE w.parent_id IS NOT NULL
          AND w.depth < 1000
      )
      SELECT
        EXISTS (SELECT 1 FROM walk WHERE id = $2 OR parent_id = $2),
        EXISTS (SELECT 1 FROM walk WHERE depth >= 1000)
    $q$,
    quote_ident(parent_column),
    quote_ident(TG_TABLE_NAME)
  )
  INTO cycle_found, depth_hit
  USING new_parent, NEW.id;

  IF depth_hit THEN
    RAISE EXCEPTION 'hierarchy walk exceeded 1000 levels in %', TG_TABLE_NAME
      USING ERRCODE = '23514';
  END IF;
  IF cycle_found THEN
    RAISE EXCEPTION 'hierarchy cycle detected in %', TG_TABLE_NAME
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Active position edges whose date ranges overlap form the graph.
-- The walk carries the intersecting range, so two edges that both meet the
-- new row but do not coexist on any shared date are not treated as a path.
CREATE OR REPLACE FUNCTION prevent_position_relation_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  cycle_found boolean;
BEGIN
  IF NEW.parent_position_id = NEW.child_position_id THEN
    RAISE EXCEPTION 'position relation cannot reference itself'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> 'ACTIVE'::"ActiveStatus" THEN
    RETURN NEW;
  END IF;
  IF NEW.end_date IS NOT NULL AND NEW.end_date < NEW.start_date THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.company_id IS DISTINCT FROM NEW.company_id THEN
    IF OLD.company_id < NEW.company_id THEN
      PERFORM hr_lock_company(OLD.company_id);
      PERFORM hr_lock_company(NEW.company_id);
    ELSE
      PERFORM hr_lock_company(NEW.company_id);
      PERFORM hr_lock_company(OLD.company_id);
    END IF;
  ELSE
    PERFORM hr_lock_company(NEW.company_id);
  END IF;

  WITH RECURSIVE walk AS (
    SELECT
      pr.child_position_id AS node,
      hr_assignment_range(pr.start_date, pr.end_date)
        * hr_assignment_range(NEW.start_date, NEW.end_date) AS span,
      1 AS depth
    FROM position_relations pr
    WHERE pr.parent_position_id = NEW.child_position_id
      AND pr.id <> NEW.id
      AND pr.status = 'ACTIVE'::"ActiveStatus"
      AND hr_assignment_range(pr.start_date, pr.end_date)
          && hr_assignment_range(NEW.start_date, NEW.end_date)
    UNION ALL
    SELECT
      pr.child_position_id,
      w.span * hr_assignment_range(pr.start_date, pr.end_date),
      w.depth + 1
    FROM position_relations pr
    JOIN walk w ON pr.parent_position_id = w.node
    WHERE pr.id <> NEW.id
      AND pr.status = 'ACTIVE'::"ActiveStatus"
      AND w.depth < 1000
      AND w.span IS NOT NULL
      AND NOT isempty(w.span)
      AND hr_assignment_range(pr.start_date, pr.end_date) && w.span
  )
  SELECT EXISTS (
    SELECT 1
    FROM walk
    WHERE node = NEW.parent_position_id
       OR depth >= 1000
  )
  INTO cycle_found;

  IF cycle_found THEN
    RAISE EXCEPTION 'position relation cycle detected from % to %', NEW.parent_position_id, NEW.child_position_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  conflict_count bigint;
BEGIN
  conflict_count := preflight_tree_cycle_count('departments', 'parent_id');
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight departments hierarchy cycle failed: % row(s)', conflict_count;
  END IF;
  conflict_count := preflight_tree_cycle_count('job_families', 'parent_id');
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight job_families hierarchy cycle failed: % row(s)', conflict_count;
  END IF;
  conflict_count := preflight_tree_cycle_count('jobs', 'parent_job_id');
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight jobs hierarchy cycle failed: % row(s)', conflict_count;
  END IF;
  conflict_count := preflight_tree_cycle_count('competency_categories', 'parent_id');
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight competency_categories hierarchy cycle failed: % row(s)', conflict_count;
  END IF;
  conflict_count := preflight_tree_cycle_count('industries', 'parent_id');
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight industries hierarchy cycle failed: % row(s)', conflict_count;
  END IF;
  conflict_count := preflight_tree_cycle_count('performance_goals', 'parent_goal_id');
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight performance_goals hierarchy cycle failed: % row(s)', conflict_count;
  END IF;
END $$;

-- Position-relation cycle preflight. Same overlap rule as the trigger.
-- SELECT id, parent_position_id, child_position_id, start_date, end_date
-- FROM position_relations
-- WHERE status = 'ACTIVE';
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  WITH RECURSIVE active_edges AS (
    SELECT
      id,
      parent_position_id,
      child_position_id,
      hr_assignment_range(start_date, end_date) AS span
    FROM position_relations
    WHERE status = 'ACTIVE'::"ActiveStatus"
  ),
  walk AS (
    SELECT
      e.id AS origin_id,
      e.parent_position_id AS origin_parent,
      e.child_position_id AS node,
      e.span,
      ARRAY[e.id] AS seen,
      1 AS depth
    FROM active_edges e
    UNION ALL
    SELECT
      w.origin_id,
      w.origin_parent,
      e.child_position_id,
      w.span * e.span,
      w.seen || e.id,
      w.depth + 1
    FROM walk w
    JOIN active_edges e ON e.parent_position_id = w.node
    WHERE w.depth < 1000
      AND NOT e.id = ANY (w.seen)
      AND w.span IS NOT NULL
      AND e.span IS NOT NULL
      AND NOT isempty(w.span)
      AND e.span && w.span
  )
  SELECT count(*) INTO conflict_count
  FROM walk
  WHERE node = origin_parent
     OR depth >= 1000;

  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight position_relations cycle failed: % path row(s)', conflict_count;
  END IF;
END $$;

DROP TRIGGER IF EXISTS departments_prevent_cycle ON departments;
CREATE TRIGGER departments_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_id, company_id ON departments
  FOR EACH ROW
  EXECUTE FUNCTION prevent_tree_cycle('parent_id', 'company_id');

DROP TRIGGER IF EXISTS job_families_prevent_cycle ON job_families;
CREATE TRIGGER job_families_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_id, company_id ON job_families
  FOR EACH ROW
  EXECUTE FUNCTION prevent_tree_cycle('parent_id', 'company_id');

DROP TRIGGER IF EXISTS jobs_prevent_cycle ON jobs;
CREATE TRIGGER jobs_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_job_id, company_id ON jobs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_tree_cycle('parent_job_id', 'company_id');

DROP TRIGGER IF EXISTS competency_categories_prevent_cycle ON competency_categories;
CREATE TRIGGER competency_categories_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_id, company_id ON competency_categories
  FOR EACH ROW
  EXECUTE FUNCTION prevent_tree_cycle('parent_id', 'company_id');

DROP TRIGGER IF EXISTS industries_prevent_cycle ON industries;
CREATE TRIGGER industries_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_id ON industries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_tree_cycle('parent_id', '');

DROP TRIGGER IF EXISTS performance_goals_prevent_cycle ON performance_goals;
CREATE TRIGGER performance_goals_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_goal_id, company_id ON performance_goals
  FOR EACH ROW
  EXECUTE FUNCTION prevent_tree_cycle('parent_goal_id', 'company_id');

DROP TRIGGER IF EXISTS position_relations_prevent_cycle ON position_relations;
CREATE TRIGGER position_relations_prevent_cycle
  BEFORE INSERT OR UPDATE OF parent_position_id, child_position_id, start_date, end_date, status, company_id
  ON position_relations
  FOR EACH ROW
  EXECUTE FUNCTION prevent_position_relation_cycle();

-- ---------------------------------------------------------------------------
-- FIX 6: position capacity
-- capacity is a seat count for assignment_type PRIMARY and status ACTIVE.
-- TEMPORARY, PROJECT, SUSPENDED, and ENDED rows do not consume a seat.
-- allocation_percentage is not added into the seat count.
-- ---------------------------------------------------------------------------

-- SELECT p.id, p.capacity, position_seat_peak(p.id, NULL, NULL, NULL, false) AS peak
-- FROM positions p
-- WHERE position_seat_peak(p.id, NULL, NULL, NULL, false) > p.capacity;
DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM positions p
  WHERE position_seat_peak(p.id, NULL, NULL, NULL, false) > p.capacity;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight position capacity failed: % position(s) exceed capacity', conflict_count;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION enforce_position_capacity_on_assignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  cap integer;
  peak integer;
BEGIN
  IF NEW.assignment_type <> 'PRIMARY'::"AssignmentType"
     OR NEW.status <> 'ACTIVE'::"AssignmentStatus" THEN
    RETURN NEW;
  END IF;
  IF NEW.end_date IS NOT NULL AND NEW.end_date < NEW.start_date THEN
    RETURN NEW;
  END IF;

  -- Separate statement from the peak query so READ COMMITTED refreshes
  -- after waiting on this row lock.
  SELECT capacity INTO cap
  FROM positions
  WHERE id = NEW.position_id
  FOR UPDATE;

  IF cap IS NULL THEN
    RAISE EXCEPTION 'position % not found for capacity check', NEW.position_id
      USING ERRCODE = '23503';
  END IF;

  peak := position_seat_peak(NEW.position_id, NEW.id, NEW.start_date, NEW.end_date, true);
  IF peak > cap THEN
    RAISE EXCEPTION 'position % allows % concurrent primary assignment(s); this change would require %',
      NEW.position_id, cap, peak
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_position_capacity_on_position()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  peak integer;
BEGIN
  IF NEW.capacity IS NOT DISTINCT FROM OLD.capacity THEN
    RETURN NEW;
  END IF;

  peak := position_seat_peak(NEW.id, NULL, NULL, NULL, false);
  IF peak > NEW.capacity THEN
    RAISE EXCEPTION 'cannot set position % capacity to %; peak concurrent primary assignments is %',
      NEW.id, NEW.capacity, peak
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS employee_position_assignments_capacity ON employee_position_assignments;
CREATE TRIGGER employee_position_assignments_capacity
  BEFORE INSERT OR UPDATE OF position_id, assignment_type, status, start_date, end_date
  ON employee_position_assignments
  FOR EACH ROW
  EXECUTE FUNCTION enforce_position_capacity_on_assignment();

DROP TRIGGER IF EXISTS positions_capacity_update ON positions;
CREATE TRIGGER positions_capacity_update
  BEFORE UPDATE OF capacity ON positions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_position_capacity_on_position();

-- ---------------------------------------------------------------------------
-- FIX 1: tenant rules that are not composite foreign keys
-- Polymorphic reference columns are intentionally not given a type catalog.
-- ---------------------------------------------------------------------------

-- Existing system-role policy:
--   SUPER_ADMIN is assigned only with company_id null.
--   COMPANY_ADMIN and EMPLOYEE are system role rows with company_id null;
--   each assignment names a company. HR_MANAGER is a company-owned custom role.
--   A role owned by a company can be assigned only in that company.
CREATE OR REPLACE FUNCTION assert_role_assignment(p_role_id uuid, p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  role_company uuid;
  role_code text;
BEGIN
  -- Lock the role for the rest of the transaction. A concurrent change to the
  -- role code or company waits, then sees this assignment.
  SELECT company_id, code INTO role_company, role_code
  FROM roles
  WHERE id = p_role_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'role % not found', p_role_id
      USING ERRCODE = '23503';
  END IF;

  IF role_company IS NULL
     AND role_code NOT IN ('SUPER_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE') THEN
    RAISE EXCEPTION 'role % has no company and is not one of the system roles', p_role_id
      USING ERRCODE = '23514';
  END IF;

  IF role_company IS NOT NULL AND role_company IS DISTINCT FROM p_company_id THEN
    RAISE EXCEPTION 'role % belongs to company % and cannot be assigned in company %',
      p_role_id, role_company, p_company_id
      USING ERRCODE = '23514';
  END IF;

  IF role_code = 'SUPER_ADMIN' AND p_company_id IS NOT NULL THEN
    RAISE EXCEPTION 'SUPER_ADMIN can only be assigned globally'
      USING ERRCODE = '23514';
  END IF;

  IF p_company_id IS NULL AND role_code IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'only SUPER_ADMIN can be assigned globally'
      USING ERRCODE = '23514';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_user_company_role_tenant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM assert_role_assignment(NEW.role_id, NEW.company_id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_role_company_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  assignment_company uuid;
BEGIN
  -- The role row is not updated yet, so this uses NEW rather than re-reading roles.
  IF NEW.company_id IS NULL
     AND NEW.code NOT IN ('SUPER_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE') THEN
    RAISE EXCEPTION 'a role without a company must use a system role code'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.company_id IS NOT DISTINCT FROM OLD.company_id
       AND NEW.code IS NOT DISTINCT FROM OLD.code THEN
      RETURN NEW;
    END IF;
  END IF;

  FOR assignment_company IN
    SELECT company_id FROM user_company_roles WHERE role_id = NEW.id
  LOOP
    IF NEW.company_id IS NOT NULL AND NEW.company_id IS DISTINCT FROM assignment_company THEN
      RAISE EXCEPTION 'role % still has assignments outside company %', NEW.id, NEW.company_id
        USING ERRCODE = '23514';
    END IF;
    IF NEW.code = 'SUPER_ADMIN' AND assignment_company IS NOT NULL THEN
      RAISE EXCEPTION 'SUPER_ADMIN can only be assigned globally'
        USING ERRCODE = '23514';
    END IF;
    IF assignment_company IS NULL AND NEW.code IS DISTINCT FROM 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'only SUPER_ADMIN can be assigned globally'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_actor_company_access()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  goal_company uuid;
  competency_company uuid;
BEGIN
  IF TG_TABLE_NAME = 'evaluation_cycles' THEN
    PERFORM assert_user_company_access(NEW.created_by, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'performance_goals' THEN
    PERFORM assert_user_company_access(NEW.created_by, NEW.company_id);
  ELSIF TG_TABLE_NAME = 'performance_goal_updates' THEN
    SELECT company_id INTO goal_company FROM performance_goals WHERE id = NEW.goal_id;
    PERFORM assert_user_company_access(NEW.submitted_by, goal_company);
  ELSIF TG_TABLE_NAME = 'files' THEN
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
  END IF;
  RETURN NEW;
END;
$$;

-- Evaluation and assessment items already share company, employee, and cycle
-- through composite foreign keys. This only checks the position snapshot when
-- both sides recorded one.
CREATE OR REPLACE FUNCTION enforce_evaluation_item_position()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  parent_position uuid;
  assignment_position uuid;
BEGIN
  IF NEW.assignment_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'performance_evaluation_items' THEN
    SELECT position_assignment_id INTO parent_position
    FROM performance_evaluations
    WHERE id = NEW.evaluation_id;
  ELSE
    SELECT position_assignment_id INTO parent_position
    FROM competency_assessments
    WHERE id = NEW.assessment_id;
  END IF;

  SELECT evaluatee_position_assignment_id INTO assignment_position
  FROM evaluation_assignments
  WHERE id = NEW.assignment_id;

  IF parent_position IS NOT NULL
     AND assignment_position IS NOT NULL
     AND parent_position IS DISTINCT FROM assignment_position THEN
    RAISE EXCEPTION 'evaluation item % cites a position assignment that does not match its parent file', NEW.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  conflict_count bigint;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM roles
  WHERE company_id IS NULL
    AND code NOT IN ('SUPER_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE');
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight roles system code policy failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM user_company_roles ucr
  JOIN roles r ON r.id = ucr.role_id
  WHERE (r.company_id IS NOT NULL AND r.company_id IS DISTINCT FROM ucr.company_id)
     OR (r.code = 'SUPER_ADMIN' AND ucr.company_id IS NOT NULL)
     OR (ucr.company_id IS NULL AND r.code IS DISTINCT FROM 'SUPER_ADMIN')
     OR (
       r.company_id IS NULL
       AND r.code NOT IN ('SUPER_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE')
     );
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight user_company_roles tenant failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM workflow_task_history h
  WHERE h.changed_by_user_id IS NOT NULL
    AND h.changed_by_employee_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM users u
      JOIN employees e ON e.person_id = u.person_id
      WHERE u.id = h.changed_by_user_id
        AND e.id = h.changed_by_employee_id
    );
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight workflow_task_history same person failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM user_position_scopes s
  WHERE NOT EXISTS (
    SELECT 1
    FROM user_company_roles ucr
    WHERE ucr.user_id = s.user_id
      AND ucr.company_id = s.company_id
  );
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight user_position_scopes company membership failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM user_position_scopes s
  JOIN positions p ON p.id = s.position_id
  WHERE s.department_id IS NOT NULL
    AND p.department_id IS DISTINCT FROM s.department_id
    AND NOT EXISTS (
      SELECT 1
      FROM departments d
      WHERE d.id = s.department_id
        AND d.company_id = s.company_id
        AND d.manager_position_id = s.position_id
    );
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight user_position_scopes department relation failed: % row(s)', conflict_count;
  END IF;

  SELECT count(*) INTO conflict_count
  FROM (
    SELECT user_id, company_id, position_id, department_id, scope_type
    FROM user_position_scopes
    GROUP BY user_id, company_id, position_id, department_id, scope_type
    HAVING count(*) > 1
  ) duplicated;
  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'preflight user_position_scopes duplicates failed: % row(s)', conflict_count;
  END IF;
END $$;

DROP TRIGGER IF EXISTS user_company_roles_tenant ON user_company_roles;
CREATE TRIGGER user_company_roles_tenant
  BEFORE INSERT OR UPDATE OF user_id, company_id, role_id ON user_company_roles
  FOR EACH ROW
  EXECUTE FUNCTION enforce_user_company_role_tenant();

DROP TRIGGER IF EXISTS roles_company_change ON roles;
CREATE TRIGGER roles_company_change
  BEFORE INSERT OR UPDATE OF company_id, code ON roles
  FOR EACH ROW
  EXECUTE FUNCTION enforce_role_company_change();

DROP TRIGGER IF EXISTS evaluation_cycles_actor_company ON evaluation_cycles;
CREATE TRIGGER evaluation_cycles_actor_company
  BEFORE INSERT OR UPDATE OF created_by, company_id ON evaluation_cycles
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS performance_goals_actor_company ON performance_goals;
CREATE TRIGGER performance_goals_actor_company
  BEFORE INSERT OR UPDATE OF created_by, company_id ON performance_goals
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS performance_goal_updates_actor_company ON performance_goal_updates;
CREATE TRIGGER performance_goal_updates_actor_company
  BEFORE INSERT OR UPDATE OF goal_id, submitted_by ON performance_goal_updates
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS files_actor_company ON files;
CREATE TRIGGER files_actor_company
  BEFORE INSERT OR UPDATE OF uploaded_by, company_id ON files
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS notifications_actor_company ON notifications;
CREATE TRIGGER notifications_actor_company
  BEFORE INSERT OR UPDATE OF user_id, company_id ON notifications
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS job_analyses_actor_company ON job_analyses;
CREATE TRIGGER job_analyses_actor_company
  BEFORE INSERT OR UPDATE OF analyzed_by, approved_by, company_id ON job_analyses
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS employee_competency_history_actor_company ON employee_competency_history;
CREATE TRIGGER employee_competency_history_actor_company
  BEFORE INSERT OR UPDATE OF changed_by, competency_id ON employee_competency_history
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS workflow_tasks_actor_company ON workflow_tasks;
CREATE TRIGGER workflow_tasks_actor_company
  BEFORE INSERT OR UPDATE OF assigned_user_id, assigned_employee_id, company_id ON workflow_tasks
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS workflow_task_history_actor_company ON workflow_task_history;
CREATE TRIGGER workflow_task_history_actor_company
  BEFORE INSERT OR UPDATE OF changed_by_user_id, changed_by_employee_id, company_id ON workflow_task_history
  FOR EACH ROW
  EXECUTE FUNCTION enforce_actor_company_access();

DROP TRIGGER IF EXISTS performance_evaluation_items_position ON performance_evaluation_items;
CREATE TRIGGER performance_evaluation_items_position
  BEFORE INSERT OR UPDATE OF evaluation_id, assignment_id ON performance_evaluation_items
  FOR EACH ROW
  EXECUTE FUNCTION enforce_evaluation_item_position();

DROP TRIGGER IF EXISTS competency_assessment_items_position ON competency_assessment_items;
CREATE TRIGGER competency_assessment_items_position
  BEFORE INSERT OR UPDATE OF assessment_id, assignment_id ON competency_assessment_items
  FOR EACH ROW
  EXECUTE FUNCTION enforce_evaluation_item_position();

-- Polymorphic columns with no foreign key, left for the backend:
--   workflow_instances.reference_type + reference_id
--   notifications.reference_type + reference_id
--   audit_logs.entity_type + entity_id
--   competency_development_plans.training_id
-- The notification pair must both be null or both be set. That does not prove
-- the referenced row exists or belongs to the notification's company.
-- Audit logs are not membership-checked, so a security event can still be stored.

-- ---------------------------------------------------------------------------
-- FIX 9 and FIX 10: append-only history, and required workflow transitions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION reject_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME
    USING ERRCODE = '23514';
END;
$$;

-- A matching history row from an earlier transaction must not satisfy a later
-- change. The BEFORE trigger counts matching rows. The deferred trigger
-- requires that count to have grown. Insert the history row after the parent
-- change and before commit. Dynamic SQL is required because the guard table
-- is created in this transaction.
CREATE OR REPLACE FUNCTION hr_history_guard_ready()
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_temp, pg_catalog, public
AS $$
BEGIN
  EXECUTE $q$
    CREATE TEMP TABLE IF NOT EXISTS hr_history_guard (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      entity_id uuid NOT NULL,
      kind text NOT NULL,
      prior_count integer NOT NULL
    ) ON COMMIT DROP
  $q$;
END;
$$;

CREATE OR REPLACE FUNCTION hr_history_note(p_entity_id uuid, p_kind text, p_prior integer)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_temp, pg_catalog, public
AS $$
BEGIN
  PERFORM hr_history_guard_ready();
  EXECUTE
    'INSERT INTO pg_temp.hr_history_guard (entity_id, kind, prior_count) VALUES ($1, $2, $3)'
    USING p_entity_id, p_kind, p_prior;
END;
$$;

CREATE OR REPLACE FUNCTION hr_history_claim(p_entity_id uuid, p_kind text)
RETURNS integer
LANGUAGE plpgsql
SET search_path = pg_temp, pg_catalog, public
AS $$
DECLARE
  prior integer;
  guard_id bigint;
BEGIN
  PERFORM hr_history_guard_ready();
  EXECUTE
    $q$
      SELECT id, prior_count
      FROM pg_temp.hr_history_guard
      WHERE entity_id = $1 AND kind = $2
      ORDER BY id
      LIMIT 1
    $q$
    INTO guard_id, prior
    USING p_entity_id, p_kind;

  IF guard_id IS NULL THEN
    RAISE EXCEPTION 'history guard is missing for %', p_entity_id
      USING ERRCODE = '23514';
  END IF;

  EXECUTE 'DELETE FROM pg_temp.hr_history_guard WHERE id = $1' USING guard_id;
  RETURN prior;
END;
$$;

CREATE OR REPLACE FUNCTION workflow_task_history_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  prior integer;
  kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    kind := 'task:insert:' || NEW.status::text;
    SELECT count(*) INTO prior
    FROM workflow_task_history h
    WHERE h.task_id = NEW.id
      AND h.from_status IS NULL
      AND h.to_status = NEW.status;
  ELSE
    kind := 'task:update:' || OLD.status::text || '>' || NEW.status::text;
    SELECT count(*) INTO prior
    FROM workflow_task_history h
    WHERE h.task_id = NEW.id
      AND h.from_status IS NOT DISTINCT FROM OLD.status
      AND h.to_status = NEW.status;
  END IF;

  PERFORM hr_history_note(NEW.id, kind, prior);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION workflow_task_history_required()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  prior integer;
  current_count integer;
  kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    kind := 'task:insert:' || NEW.status::text;
    prior := hr_history_claim(NEW.id, kind);
    SELECT count(*) INTO current_count
    FROM workflow_task_history h
    WHERE h.task_id = NEW.id
      AND h.from_status IS NULL
      AND h.to_status = NEW.status;
  ELSE
    kind := 'task:update:' || OLD.status::text || '>' || NEW.status::text;
    prior := hr_history_claim(NEW.id, kind);
    SELECT count(*) INTO current_count
    FROM workflow_task_history h
    WHERE h.task_id = NEW.id
      AND h.from_status IS NOT DISTINCT FROM OLD.status
      AND h.to_status = NEW.status;
  END IF;

  IF current_count <= prior THEN
    RAISE EXCEPTION 'workflow task % requires a new history row for this change in the same transaction', NEW.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION employee_competency_history_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  prior integer;
  kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.current_level_id IS NOT DISTINCT FROM NEW.current_level_id THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    kind := 'competency:insert:' || NEW.current_level_id::text;
    SELECT count(*) INTO prior
    FROM employee_competency_history h
    WHERE h.employee_competency_id = NEW.id
      AND h.competency_id = NEW.competency_id
      AND h.previous_level_id IS NULL
      AND h.new_level_id = NEW.current_level_id;
  ELSE
    kind := 'competency:update:' || OLD.current_level_id::text || '>' || NEW.current_level_id::text;
    SELECT count(*) INTO prior
    FROM employee_competency_history h
    WHERE h.employee_competency_id = NEW.id
      AND h.competency_id = NEW.competency_id
      AND h.previous_level_id IS NOT DISTINCT FROM OLD.current_level_id
      AND h.new_level_id = NEW.current_level_id;
  END IF;

  PERFORM hr_history_note(NEW.id, kind, prior);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION employee_competency_history_required()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  prior integer;
  current_count integer;
  kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.current_level_id IS NOT DISTINCT FROM NEW.current_level_id THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    kind := 'competency:insert:' || NEW.current_level_id::text;
    prior := hr_history_claim(NEW.id, kind);
    SELECT count(*) INTO current_count
    FROM employee_competency_history h
    WHERE h.employee_competency_id = NEW.id
      AND h.competency_id = NEW.competency_id
      AND h.previous_level_id IS NULL
      AND h.new_level_id = NEW.current_level_id;
  ELSE
    kind := 'competency:update:' || OLD.current_level_id::text || '>' || NEW.current_level_id::text;
    prior := hr_history_claim(NEW.id, kind);
    SELECT count(*) INTO current_count
    FROM employee_competency_history h
    WHERE h.employee_competency_id = NEW.id
      AND h.competency_id = NEW.competency_id
      AND h.previous_level_id IS NOT DISTINCT FROM OLD.current_level_id
      AND h.new_level_id = NEW.current_level_id;
  END IF;

  IF current_count <= prior THEN
    RAISE EXCEPTION 'employee competency % requires a new history row for this level change in the same transaction', NEW.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS workflow_task_history_no_update ON workflow_task_history;
CREATE TRIGGER workflow_task_history_no_update
  BEFORE UPDATE ON workflow_task_history
  FOR EACH ROW
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS workflow_task_history_no_delete ON workflow_task_history;
CREATE TRIGGER workflow_task_history_no_delete
  BEFORE DELETE ON workflow_task_history
  FOR EACH ROW
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS workflow_task_history_no_truncate ON workflow_task_history;
CREATE TRIGGER workflow_task_history_no_truncate
  BEFORE TRUNCATE ON workflow_task_history
  FOR EACH STATEMENT
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS employee_competency_history_no_update ON employee_competency_history;
CREATE TRIGGER employee_competency_history_no_update
  BEFORE UPDATE ON employee_competency_history
  FOR EACH ROW
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS employee_competency_history_no_delete ON employee_competency_history;
CREATE TRIGGER employee_competency_history_no_delete
  BEFORE DELETE ON employee_competency_history
  FOR EACH ROW
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS employee_competency_history_no_truncate ON employee_competency_history;
CREATE TRIGGER employee_competency_history_no_truncate
  BEFORE TRUNCATE ON employee_competency_history
  FOR EACH STATEMENT
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs;
CREATE TRIGGER audit_logs_no_update
  BEFORE UPDATE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS audit_logs_no_delete ON audit_logs;
CREATE TRIGGER audit_logs_no_delete
  BEFORE DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS audit_logs_no_truncate ON audit_logs;
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION reject_history_mutation();

DROP TRIGGER IF EXISTS workflow_tasks_history_snapshot ON workflow_tasks;
CREATE TRIGGER workflow_tasks_history_snapshot
  BEFORE INSERT OR UPDATE ON workflow_tasks
  FOR EACH ROW
  EXECUTE FUNCTION workflow_task_history_snapshot();

DROP TRIGGER IF EXISTS workflow_tasks_history_required ON workflow_tasks;
CREATE CONSTRAINT TRIGGER workflow_tasks_history_required
  AFTER INSERT OR UPDATE ON workflow_tasks
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION workflow_task_history_required();

DROP TRIGGER IF EXISTS employee_competencies_history_snapshot ON employee_competencies;
CREATE TRIGGER employee_competencies_history_snapshot
  BEFORE INSERT OR UPDATE ON employee_competencies
  FOR EACH ROW
  EXECUTE FUNCTION employee_competency_history_snapshot();

DROP TRIGGER IF EXISTS employee_competencies_history_required ON employee_competencies;
CREATE CONSTRAINT TRIGGER employee_competencies_history_required
  AFTER INSERT OR UPDATE ON employee_competencies
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION employee_competency_history_required();

-- NULL department_id values are equal for this key. PostgreSQL 15+.
CREATE UNIQUE INDEX IF NOT EXISTS user_position_scopes_assignment_key
  ON user_position_scopes (user_id, company_id, position_id, department_id, scope_type)
  NULLS NOT DISTINCT;

CREATE OR REPLACE FUNCTION enforce_user_position_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  position_department uuid;
BEGIN
  -- Share-lock the membership rows so a concurrent delete waits until this
  -- scope is visible, then the delete trigger can reject it.
  PERFORM 1
  FROM user_company_roles ucr
  WHERE ucr.user_id = NEW.user_id
    AND ucr.company_id = NEW.company_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user % has no role in company %', NEW.user_id, NEW.company_id
      USING ERRCODE = '23514';
  END IF;

  IF NEW.department_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT department_id INTO position_department
  FROM positions
  WHERE id = NEW.position_id;

  IF position_department IS NOT DISTINCT FROM NEW.department_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM departments d
    WHERE d.id = NEW.department_id
      AND d.company_id = NEW.company_id
      AND d.manager_position_id = NEW.position_id
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'department % is neither the department of position % nor managed by it',
    NEW.department_id, NEW.position_id
    USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS user_position_scopes_integrity ON user_position_scopes;
CREATE TRIGGER user_position_scopes_integrity
  BEFORE INSERT OR UPDATE OF user_id, company_id, position_id, department_id, scope_type
  ON user_position_scopes
  FOR EACH ROW
  EXECUTE FUNCTION enforce_user_position_scope();

-- A scope is not a foreign key to one role row: a user may hold several roles
-- in the same company. Removing the last role for that company is rejected
-- while a scope still exists. Delete or move the scope first.
CREATE OR REPLACE FUNCTION enforce_scope_membership_on_role_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
     AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.company_id IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  PERFORM 1
  FROM user_position_scopes
  WHERE user_id = OLD.user_id
    AND company_id = OLD.company_id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM user_position_scopes
    WHERE user_id = OLD.user_id
      AND company_id = OLD.company_id
  ) AND NOT EXISTS (
    SELECT 1
    FROM user_company_roles
    WHERE user_id = OLD.user_id
      AND company_id = OLD.company_id
      AND id <> OLD.id
  ) THEN
    RAISE EXCEPTION 'cannot remove the last role of user % in company % while a position scope exists',
      OLD.user_id, OLD.company_id
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_company_roles_scope_membership ON user_company_roles;
CREATE TRIGGER user_company_roles_scope_membership
  BEFORE DELETE OR UPDATE OF user_id, company_id ON user_company_roles
  FOR EACH ROW
  EXECUTE FUNCTION enforce_scope_membership_on_role_change();

-- Share lock: starting or reopening an instance.
-- Exclusive lock: changing the definition or a step.
-- Taken on the definition row so the two sides wait for each other.
CREATE OR REPLACE FUNCTION hr_lock_workflow(p_workflow_id uuid, p_exclusive boolean)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  found uuid;
BEGIN
  IF p_exclusive THEN
    SELECT id INTO found
    FROM workflow_definitions
    WHERE id = p_workflow_id
    FOR UPDATE;
  ELSE
    SELECT id INTO found
    FROM workflow_definitions
    WHERE id = p_workflow_id
    FOR SHARE;
  END IF;

  IF found IS NULL THEN
    RAISE EXCEPTION 'workflow % not found', p_workflow_id
      USING ERRCODE = '23503';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION hr_lock_workflow_pair(p_first uuid, p_second uuid, p_exclusive boolean)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_second IS NULL OR p_first = p_second THEN
    PERFORM hr_lock_workflow(p_first, p_exclusive);
    RETURN;
  END IF;

  IF p_first < p_second THEN
    PERFORM hr_lock_workflow(p_first, p_exclusive);
    PERFORM hr_lock_workflow(p_second, p_exclusive);
  ELSE
    PERFORM hr_lock_workflow(p_second, p_exclusive);
    PERFORM hr_lock_workflow(p_first, p_exclusive);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_workflow_instance_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  new_open boolean;
  old_open boolean;
BEGIN
  new_open := NEW.status IN (
    'PENDING'::"WorkflowInstanceStatus",
    'RUNNING'::"WorkflowInstanceStatus"
  );
  old_open := TG_OP = 'UPDATE' AND OLD.status IN (
    'PENDING'::"WorkflowInstanceStatus",
    'RUNNING'::"WorkflowInstanceStatus"
  );

  IF new_open AND old_open AND OLD.workflow_id IS DISTINCT FROM NEW.workflow_id THEN
    PERFORM hr_lock_workflow_pair(OLD.workflow_id, NEW.workflow_id, false);
  ELSIF new_open THEN
    PERFORM hr_lock_workflow(NEW.workflow_id, false);
  ELSIF old_open AND OLD.workflow_id IS DISTINCT FROM NEW.workflow_id THEN
    PERFORM hr_lock_workflow(OLD.workflow_id, false);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_workflow_definition_frozen()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  open_instances boolean;
BEGIN
  -- The UPDATE already holds this row. Locking it again keeps the same order
  -- as step changes: definition first, then the instance check.
  PERFORM hr_lock_workflow(OLD.id, true);

  SELECT EXISTS (
    SELECT 1
    FROM workflow_instances
    WHERE workflow_id = OLD.id
      AND status IN ('PENDING'::"WorkflowInstanceStatus", 'RUNNING'::"WorkflowInstanceStatus")
  ) INTO open_instances;

  IF open_instances AND (
    NEW.name IS DISTINCT FROM OLD.name
    OR NEW.module IS DISTINCT FROM OLD.module
    OR NEW.description IS DISTINCT FROM OLD.description
    OR NEW.version IS DISTINCT FROM OLD.version
    OR NEW.company_id IS DISTINCT FROM OLD.company_id
  ) THEN
    RAISE EXCEPTION 'workflow % has pending or running instances and cannot be changed', OLD.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_workflow_step_frozen()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  target_workflow uuid;
BEGIN
  target_workflow := CASE WHEN TG_OP = 'DELETE' THEN OLD.workflow_id ELSE NEW.workflow_id END;

  IF TG_OP = 'UPDATE' AND OLD.workflow_id IS DISTINCT FROM NEW.workflow_id THEN
    PERFORM hr_lock_workflow_pair(OLD.workflow_id, NEW.workflow_id, true);
  ELSE
    PERFORM hr_lock_workflow(target_workflow, true);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM workflow_instances
    WHERE workflow_id = target_workflow
      AND status IN ('PENDING'::"WorkflowInstanceStatus", 'RUNNING'::"WorkflowInstanceStatus")
  ) OR (
    TG_OP = 'UPDATE'
    AND NEW.workflow_id IS DISTINCT FROM OLD.workflow_id
    AND EXISTS (
      SELECT 1
      FROM workflow_instances
      WHERE workflow_id = OLD.workflow_id
        AND status IN ('PENDING'::"WorkflowInstanceStatus", 'RUNNING'::"WorkflowInstanceStatus")
    )
  ) THEN
    RAISE EXCEPTION 'workflow steps cannot change while an instance is pending or running'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workflow_instances_definition_lock ON workflow_instances;
CREATE TRIGGER workflow_instances_definition_lock
  BEFORE INSERT OR UPDATE OF status, workflow_id ON workflow_instances
  FOR EACH ROW
  EXECUTE FUNCTION enforce_workflow_instance_lock();

DROP TRIGGER IF EXISTS workflow_definitions_frozen ON workflow_definitions;
CREATE TRIGGER workflow_definitions_frozen
  BEFORE UPDATE OF name, module, description, version, company_id ON workflow_definitions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_workflow_definition_frozen();

DROP TRIGGER IF EXISTS workflow_steps_frozen ON workflow_steps;
CREATE TRIGGER workflow_steps_frozen
  BEFORE INSERT OR UPDATE OR DELETE ON workflow_steps
  FOR EACH ROW
  EXECUTE FUNCTION enforce_workflow_step_frozen();

-- Reject a constraint or index that already has the right name and the wrong body.
DO $$
DECLARE
  item record;
  found text;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('C', 'audit_logs_entity_type_check', 'CHECK ((length(btrim(entity_type)) > 0))'),
      ('C', 'competency_categories_not_self_check', 'CHECK (((parent_id IS NULL) OR (parent_id <> id)))'),
      ('C', 'competency_development_plans_dates_check', 'CHECK (((due_date IS NULL) OR (start_date IS NULL) OR (due_date >= start_date)))'),
      ('C', 'competency_levels_level_min_check', 'CHECK ((level >= 1))'),
      ('C', 'competency_levels_title_max_length_check', 'CHECK ((char_length(title) <= 255))'),
      ('C', 'departments_not_self_check', 'CHECK (((parent_id IS NULL) OR (parent_id <> id)))'),
      ('C', 'employee_educations_dates_check', 'CHECK (((end_date IS NULL) OR (start_date IS NULL) OR (end_date >= start_date)))'),
      ('C', 'employee_experiences_current_check', 'CHECK (((NOT is_current) OR (end_date IS NULL)))'),
      ('C', 'employee_experiences_dates_check', 'CHECK (((end_date IS NULL) OR (start_date IS NULL) OR (end_date >= start_date)))'),
      ('C', 'employee_experiences_employment_company_check', 'CHECK (((experience_type <> ''EMPLOYMENT''::"ExperienceType") OR ((company_name IS NOT NULL) AND (length(btrim(company_name)) > 0))))'),
      ('C', 'employee_job_assignments_dates_check', 'CHECK (((end_date IS NULL) OR (end_date >= start_date)))'),
      ('C', 'employee_job_assignments_inactive_end_date_check', 'CHECK (((status <> ''INACTIVE''::"ActiveStatus") OR (end_date IS NOT NULL)))'),
      ('C', 'employee_job_assignments_no_overlapping_primary', 'EXCLUDE USING gist (employee_id WITH =, hr_assignment_range(start_date, end_date) WITH &&) WHERE ((is_primary AND (status = ''ACTIVE''::"ActiveStatus")))'),
      ('C', 'employee_job_assignments_no_overlapping_same_job', 'EXCLUDE USING gist (employee_id WITH =, job_id WITH =, hr_assignment_range(start_date, end_date) WITH &&) WHERE ((status = ''ACTIVE''::"ActiveStatus"))'),
      ('C', 'employee_position_assignments_allocation_check', 'CHECK (((allocation_percentage IS NULL) OR ((allocation_percentage >= (0)::numeric) AND (allocation_percentage <= (100)::numeric))))'),
      ('C', 'employee_position_assignments_dates_check', 'CHECK (((end_date IS NULL) OR (end_date >= start_date)))'),
      ('C', 'employee_position_assignments_ended_check', 'CHECK (((status <> ''ENDED''::"AssignmentStatus") OR (end_date IS NOT NULL)))'),
      ('C', 'employee_position_assignments_cancelled_metadata_check', 'CHECK (((((status)::text = ''CANCELLED''::text) AND (is_primary = false) AND (cancellation_reason IS NOT NULL) AND (length(btrim(cancellation_reason)) > 0) AND (cancelled_at IS NOT NULL) AND (cancelled_by_id IS NOT NULL)) OR (((status)::text <> ''CANCELLED''::text) AND (cancellation_reason IS NULL) AND (cancelled_at IS NULL) AND (cancelled_by_id IS NULL))))'),
      ('C', 'employee_position_assignments_no_overlapping_primary', 'EXCLUDE USING gist (employee_id WITH =, hr_assignment_range(start_date, end_date) WITH &&) WHERE ((is_primary AND (status = ANY (ARRAY[''ACTIVE''::"AssignmentStatus", ''ENDED''::"AssignmentStatus"])) AND (deleted_at IS NULL)))'),
      ('C', 'employee_position_assignments_no_overlapping_same_position', 'EXCLUDE USING gist (employee_id WITH =, position_id WITH =, hr_assignment_range(start_date, end_date) WITH &&) WHERE ((status = ANY (ARRAY[''ACTIVE''::"AssignmentStatus", ''ENDED''::"AssignmentStatus"])) AND (deleted_at IS NULL))'),
      ('C', 'employees_contract_dates_check', 'CHECK (((contract_end_date IS NULL) OR (contract_start_date IS NULL) OR (contract_end_date >= contract_start_date)))'),
      ('C', 'employees_hire_termination_check', 'CHECK (((termination_date IS NULL) OR (hire_date IS NULL) OR (termination_date >= hire_date)))'),
      ('C', 'evaluation_assignments_dates_check', 'CHECK (((completed_at IS NULL) OR (completed_at >= assigned_at)))'),
      ('C', 'evaluation_cycles_peer_count_check', 'CHECK (((peer_max_count IS NULL) OR (peer_max_count >= 0)))'),
      ('C', 'evaluation_cycles_period_check', 'CHECK ((end_date >= start_date))'),
      ('C', 'evaluation_cycles_window_check', 'CHECK ((evaluation_end >= evaluation_start))'),
      ('C', 'industries_not_self_check', 'CHECK (((parent_id IS NULL) OR (parent_id <> id)))'),
      ('C', 'job_analysis_tasks_time_check', 'CHECK (((time_percentage IS NULL) OR ((time_percentage >= (0)::numeric) AND (time_percentage <= (100)::numeric))))'),
      ('C', 'job_families_not_self_check', 'CHECK (((parent_id IS NULL) OR (parent_id <> id)))'),
      ('C', 'jobs_minimum_experience_check', 'CHECK (((minimum_experience IS NULL) OR (minimum_experience >= 0)))'),
      ('C', 'jobs_not_self_check', 'CHECK (((parent_job_id IS NULL) OR (parent_job_id <> id)))'),
      ('C', 'notifications_read_at_check', 'CHECK (((read_at IS NULL) OR (read_at >= created_at)))'),
      ('C', 'notifications_read_flag_check', 'CHECK (((NOT is_read) OR (read_at IS NOT NULL)))'),
      ('C', 'notifications_reference_pair_check', 'CHECK ((((reference_type IS NULL) AND (reference_id IS NULL)) OR ((reference_type IS NOT NULL) AND (reference_id IS NOT NULL) AND (length(btrim(reference_type)) > 0))))'),
      ('C', 'performance_development_plans_dates_check', 'CHECK (((due_date IS NULL) OR (start_date IS NULL) OR (due_date >= start_date)))'),
      ('C', 'performance_evaluations_dates_check', 'CHECK (((completed_at IS NULL) OR (submitted_at IS NULL) OR (completed_at >= submitted_at)))'),
      ('C', 'performance_goal_updates_progress_check', 'CHECK (((progress_percentage IS NULL) OR ((progress_percentage >= (0)::numeric) AND (progress_percentage <= (100)::numeric))))'),
      ('C', 'performance_goals_dates_check', 'CHECK (((due_date IS NULL) OR (start_date IS NULL) OR (due_date >= start_date)))'),
      ('C', 'performance_goals_not_self_check', 'CHECK (((parent_goal_id IS NULL) OR (parent_goal_id <> id)))'),
      ('C', 'position_job_requirements_allocation_check', 'CHECK (((allocation_percentage IS NULL) OR ((allocation_percentage >= (0)::numeric) AND (allocation_percentage <= (100)::numeric))))'),
      ('C', 'position_job_requirements_experience_check', 'CHECK (((required_experience IS NULL) OR (required_experience >= 0)))'),
      ('C', 'position_relations_dates_check', 'CHECK (((end_date IS NULL) OR (end_date >= start_date)))'),
      ('C', 'position_relations_no_overlapping_primary_manager', 'EXCLUDE USING gist (child_position_id WITH =, hr_assignment_range(start_date, end_date) WITH &&) WHERE ((is_primary AND (relation_type = ''MANAGERIAL''::"PositionRelationType") AND (status = ''ACTIVE''::"ActiveStatus")))'),
      ('C', 'position_relations_not_self_check', 'CHECK ((parent_position_id <> child_position_id))'),
      ('C', 'positions_capacity_nonnegative_check', 'CHECK ((capacity >= 0))'),
      ('C', 'user_position_scopes_department_required_check', 'CHECK (((scope_type <> ''DEPARTMENT''::"PositionScopeType") OR (department_id IS NOT NULL)))'),
      ('C', 'user_sessions_dates_check', 'CHECK (((expires_at >= created_at) AND ((revoked_at IS NULL) OR (revoked_at >= created_at))))'),
      ('C', 'workflow_definitions_version_check', 'CHECK ((version >= 1))'),
      ('C', 'workflow_instances_completed_check', 'CHECK (((status <> ''COMPLETED''::"WorkflowInstanceStatus") OR (completed_at IS NOT NULL)))'),
      ('C', 'workflow_instances_dates_check', 'CHECK (((completed_at IS NULL) OR (completed_at >= started_at)))'),
      ('C', 'workflow_instances_reference_type_check', 'CHECK ((length(btrim(reference_type)) > 0))'),
      ('C', 'workflow_steps_sequence_check', 'CHECK ((sequence >= 1))'),
      ('C', 'workflow_tasks_assignee_required_check', 'CHECK (((status = ''PENDING''::"WorkflowTaskStatus") OR (assigned_user_id IS NOT NULL) OR (assigned_employee_id IS NOT NULL)))'),
      ('C', 'workflow_tasks_completed_check', 'CHECK (((status <> ''COMPLETED''::"WorkflowTaskStatus") OR (completed_at IS NOT NULL)))'),
      ('C', 'workflow_tasks_one_assignee_check', 'CHECK (((assigned_user_id IS NULL) OR (assigned_employee_id IS NULL)))'),
      ('C', 'goal_alignments_distinct_ends_check', 'CHECK ((from_definition_id <> to_definition_id))'),
      ('I', 'ai_runs_idempotency_key', 'CREATE UNIQUE INDEX ai_runs_idempotency_key ON public.ai_runs USING btree (company_id, idempotency_key) WHERE (idempotency_key IS NOT NULL)'),
      ('I', 'goal_alignments_company_from_to_type_key', 'CREATE UNIQUE INDEX goal_alignments_company_from_to_type_key ON public.goal_alignments USING btree (company_id, from_definition_id, to_definition_id, alignment_type)'),
      ('I', 'performance_goal_definitions_id_company_id_key', 'CREATE UNIQUE INDEX performance_goal_definitions_id_company_id_key ON public.performance_goal_definitions USING btree (id, company_id)'),
      ('I', 'entity_profiles_active_company_source_key', 'CREATE UNIQUE INDEX entity_profiles_active_company_source_key ON public.entity_profiles USING btree (company_id, content_source) WHERE ((scope = ''COMPANY''::"EntityProfileScope") AND (status = ''ACTIVE''::"EntityProfileStatus"))'),
      ('I', 'entity_profiles_active_department_source_key', 'CREATE UNIQUE INDEX entity_profiles_active_department_source_key ON public.entity_profiles USING btree (company_id, department_id, content_source) WHERE ((scope = ''DEPARTMENT''::"EntityProfileScope") AND (status = ''ACTIVE''::"EntityProfileStatus"))'),
      ('I', 'entity_profiles_active_employee_source_key', 'CREATE UNIQUE INDEX entity_profiles_active_employee_source_key ON public.entity_profiles USING btree (company_id, employee_id, content_source) WHERE ((scope = ''EMPLOYEE''::"EntityProfileScope") AND (status = ''ACTIVE''::"EntityProfileStatus"))'),
      ('I', 'entity_profiles_active_job_source_key', 'CREATE UNIQUE INDEX entity_profiles_active_job_source_key ON public.entity_profiles USING btree (company_id, job_id, content_source) WHERE ((scope = ''JOB''::"EntityProfileScope") AND (status = ''ACTIVE''::"EntityProfileStatus"))'),
      ('I', 'entity_profiles_active_position_source_key', 'CREATE UNIQUE INDEX entity_profiles_active_position_source_key ON public.entity_profiles USING btree (company_id, position_id, content_source) WHERE ((scope = ''POSITION''::"EntityProfileScope") AND (status = ''ACTIVE''::"EntityProfileStatus"))'),
      ('I', 'entity_profiles_owner_source_version_key', 'CREATE UNIQUE INDEX entity_profiles_owner_source_version_key ON public.entity_profiles USING btree (company_id, scope, department_id, position_id, job_id, employee_id, content_source, version) NULLS NOT DISTINCT'),
      ('I', 'company_competencies_active_per_owner_source_key', 'CREATE UNIQUE INDEX company_competencies_active_per_owner_source_key ON public.company_competencies USING btree (company_id, competency_id, source) WHERE ((status = ''ACTIVE''::"CompetencyLineStatus") AND (profile_id IS NOT NULL))'),
      ('I', 'department_competencies_active_per_owner_source_key', 'CREATE UNIQUE INDEX department_competencies_active_per_owner_source_key ON public.department_competencies USING btree (company_id, department_id, competency_id, source) WHERE ((status = ''ACTIVE''::"CompetencyLineStatus") AND (profile_id IS NOT NULL))'),
      ('I', 'job_competencies_active_per_owner_source_key', 'CREATE UNIQUE INDEX job_competencies_active_per_owner_source_key ON public.job_competencies USING btree (company_id, job_id, competency_id, source) WHERE ((status = ''ACTIVE''::"CompetencyLineStatus") AND (profile_id IS NOT NULL))'),
      ('I', 'person_competencies_active_per_owner_source_key', 'CREATE UNIQUE INDEX person_competencies_active_per_owner_source_key ON public.person_competencies USING btree (company_id, employee_id, competency_id, source) WHERE ((status = ''ACTIVE''::"CompetencyLineStatus") AND (profile_id IS NOT NULL))'),
      ('I', 'position_competencies_active_per_owner_source_key', 'CREATE UNIQUE INDEX position_competencies_active_per_owner_source_key ON public.position_competencies USING btree (company_id, position_id, competency_id, source) WHERE ((status = ''ACTIVE''::"CompetencyLineStatus") AND (profile_id IS NOT NULL))'),
      ('I', 'competency_assessments_null_position_key', 'CREATE UNIQUE INDEX competency_assessments_null_position_key ON public.competency_assessments USING btree (cycle_id, employee_id) WHERE (position_assignment_id IS NULL)'),
      ('I', 'employee_job_assignments_active_primary_idx', 'CREATE INDEX employee_job_assignments_active_primary_idx ON public.employee_job_assignments USING btree (employee_id, start_date, end_date) WHERE ((status = ''ACTIVE''::"ActiveStatus") AND is_primary)'),
      ('I', 'employee_position_assignments_active_primary_idx', 'CREATE INDEX employee_position_assignments_active_primary_idx ON public.employee_position_assignments USING btree (position_id, start_date, end_date) WHERE ((status = ''ACTIVE''::"AssignmentStatus") AND (deleted_at IS NULL) AND (assignment_type = ''PRIMARY''::"AssignmentType"))'),
      ('I', 'evaluation_assignments_evaluatee_position_only_key', 'CREATE UNIQUE INDEX evaluation_assignments_evaluatee_position_only_key ON public.evaluation_assignments USING btree (cycle_id, evaluator_employee_id, evaluatee_employee_id, evaluation_direction, evaluatee_position_assignment_id) WHERE ((evaluator_position_assignment_id IS NULL) AND (evaluatee_position_assignment_id IS NOT NULL))'),
      ('I', 'evaluation_assignments_evaluator_position_only_key', 'CREATE UNIQUE INDEX evaluation_assignments_evaluator_position_only_key ON public.evaluation_assignments USING btree (cycle_id, evaluator_employee_id, evaluatee_employee_id, evaluation_direction, evaluator_position_assignment_id) WHERE ((evaluator_position_assignment_id IS NOT NULL) AND (evaluatee_position_assignment_id IS NULL))'),
      ('I', 'evaluation_assignments_no_position_key', 'CREATE UNIQUE INDEX evaluation_assignments_no_position_key ON public.evaluation_assignments USING btree (cycle_id, evaluator_employee_id, evaluatee_employee_id, evaluation_direction) WHERE ((evaluator_position_assignment_id IS NULL) AND (evaluatee_position_assignment_id IS NULL))'),
      ('I', 'performance_evaluations_null_position_key', 'CREATE UNIQUE INDEX performance_evaluations_null_position_key ON public.performance_evaluations USING btree (cycle_id, employee_id) WHERE (position_assignment_id IS NULL)'),
      ('I', 'position_relations_active_primary_manager_idx', 'CREATE INDEX position_relations_active_primary_manager_idx ON public.position_relations USING btree (child_position_id, start_date, end_date) WHERE ((status = ''ACTIVE''::"ActiveStatus") AND is_primary AND (relation_type = ''MANAGERIAL''::"PositionRelationType"))'),
      ('I', 'roles_system_code_key', 'CREATE UNIQUE INDEX roles_system_code_key ON public.roles USING btree (code) WHERE (company_id IS NULL)'),
      ('I', 'user_company_roles_global_assignment_key', 'CREATE UNIQUE INDEX user_company_roles_global_assignment_key ON public.user_company_roles USING btree (user_id, role_id) WHERE (company_id IS NULL)'),
      ('I', 'user_position_scopes_assignment_key', 'CREATE UNIQUE INDEX user_position_scopes_assignment_key ON public.user_position_scopes USING btree (user_id, company_id, position_id, department_id, scope_type) NULLS NOT DISTINCT'),
      ('I', 'workflow_steps_workflow_id_sequence_key', 'CREATE UNIQUE INDEX workflow_steps_workflow_id_sequence_key ON public.workflow_steps USING btree (workflow_id, sequence)'),
      ('I', 'workflow_tasks_open_employee_idx', 'CREATE INDEX workflow_tasks_open_employee_idx ON public.workflow_tasks USING btree (assigned_employee_id, due_date) WHERE ((assigned_employee_id IS NOT NULL) AND (status = ANY (ARRAY[''PENDING''::"WorkflowTaskStatus", ''IN_PROGRESS''::"WorkflowTaskStatus"])))'),
      ('I', 'workflow_tasks_open_user_idx', 'CREATE INDEX workflow_tasks_open_user_idx ON public.workflow_tasks USING btree (assigned_user_id, due_date) WHERE ((assigned_user_id IS NOT NULL) AND (status = ANY (ARRAY[''PENDING''::"WorkflowTaskStatus", ''IN_PROGRESS''::"WorkflowTaskStatus"])))')
    ) AS catalog(kind, object_name, expected)
  LOOP
    IF item.kind = 'C' THEN
      SELECT pg_get_constraintdef(oid) INTO found
      FROM pg_constraint
      WHERE conname = item.object_name
        AND connamespace = 'public'::regnamespace;
    ELSE
      SELECT pg_get_indexdef(c.oid) INTO found
      FROM pg_class c
      WHERE c.relname = item.object_name
        AND c.relnamespace = 'public'::regnamespace
        AND c.relkind = 'i';
    END IF;

    IF found IS NULL THEN
      RAISE EXCEPTION 'catalog object % is missing', item.object_name;
    END IF;
    IF found IS DISTINCT FROM item.expected THEN
      RAISE EXCEPTION 'catalog object % definition is [%], expected [%]',
        item.object_name, found, item.expected;
    END IF;
  END LOOP;
END $$;

COMMIT;
