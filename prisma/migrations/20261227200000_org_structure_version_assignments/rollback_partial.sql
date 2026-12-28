-- Manual cleanup after a failed 20261227200000 migration (run once if deploy failed mid-way).
-- psql or any SQL client against hr_database.

DROP TABLE IF EXISTS "org_structure_version_employee_job_assignments" CASCADE;
DROP TABLE IF EXISTS "org_structure_version_employee_position_assignments" CASCADE;

DROP INDEX IF EXISTS "org_structure_version_employee_position_assignments_version_id_idx";
DROP INDEX IF EXISTS "org_structure_version_employee_position_assignments_version_id_employee_id_idx";
DROP INDEX IF EXISTS "org_structure_version_employee_position_assignments_version_id_position_entity_id_idx";
DROP INDEX IF EXISTS "org_structure_version_employee_job_assignments_version_id_idx";
DROP INDEX IF EXISTS "org_structure_version_employee_job_assignments_version_id_employee_id_idx";
DROP INDEX IF EXISTS "org_structure_version_employee_job_assignments_version_id_job_entity_id_idx";
-- Truncated-name leftovers from failed run:
DROP INDEX IF EXISTS "org_structure_version_employee_position_assignments_version_id_";

ALTER TABLE "org_structure_versions" DROP COLUMN IF EXISTS "live_capture_completed_at";

-- Enum only if nothing else depends on it:
DROP TYPE IF EXISTS "OrgStructureVersionAssignmentProvenance";
-- MIXED_IMPORT on OrgStructureVersionSource cannot be removed easily; leave if already added.