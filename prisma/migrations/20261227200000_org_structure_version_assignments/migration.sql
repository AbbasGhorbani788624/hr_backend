-- Org structure version snapshot: employee position/job assignments + MIXED_IMPORT source + capture timestamp
-- Index names kept <= 63 chars (PostgreSQL truncates longer names → duplicate relation errors).

-- CreateEnum (idempotent)
DO $$ BEGIN
  CREATE TYPE "OrgStructureVersionAssignmentProvenance" AS ENUM ('LIVE_CAPTURE', 'BASE_COPY', 'IMPORT', 'DRAFT_CREATE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum
ALTER TYPE "OrgStructureVersionSource" ADD VALUE IF NOT EXISTS 'MIXED_IMPORT';

-- AlterTable
ALTER TABLE "org_structure_versions" ADD COLUMN IF NOT EXISTS "live_capture_completed_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE IF NOT EXISTS "org_structure_version_employee_position_assignments" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "employee_display_name" TEXT NOT NULL,
    "employee_code" TEXT,
    "position_entity_id" UUID NOT NULL,
    "work_department_entity_id" UUID,
    "assignment_type" "AssignmentType" NOT NULL DEFAULT 'PRIMARY',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" "AssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "source_live_assignment_id" UUID,
    "provenance" "OrgStructureVersionAssignmentProvenance" NOT NULL DEFAULT 'DRAFT_CREATE',

    CONSTRAINT "org_structure_version_employee_position_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "org_structure_version_employee_job_assignments" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "employee_display_name" TEXT NOT NULL,
    "employee_code" TEXT,
    "job_entity_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "source_live_assignment_id" UUID,
    "provenance" "OrgStructureVersionAssignmentProvenance" NOT NULL DEFAULT 'DRAFT_CREATE',

    CONSTRAINT "org_structure_version_employee_job_assignments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "osv_emp_pos_asgn_version_id_idx" ON "org_structure_version_employee_position_assignments"("version_id");
CREATE INDEX IF NOT EXISTS "osv_emp_pos_asgn_ver_employee_idx" ON "org_structure_version_employee_position_assignments"("version_id", "employee_id");
CREATE INDEX IF NOT EXISTS "osv_emp_pos_asgn_ver_position_idx" ON "org_structure_version_employee_position_assignments"("version_id", "position_entity_id");

CREATE INDEX IF NOT EXISTS "osv_emp_job_asgn_version_id_idx" ON "org_structure_version_employee_job_assignments"("version_id");
CREATE INDEX IF NOT EXISTS "osv_emp_job_asgn_ver_employee_idx" ON "org_structure_version_employee_job_assignments"("version_id", "employee_id");
CREATE INDEX IF NOT EXISTS "osv_emp_job_asgn_ver_job_idx" ON "org_structure_version_employee_job_assignments"("version_id", "job_entity_id");

DO $$ BEGIN
  ALTER TABLE "org_structure_version_employee_position_assignments" ADD CONSTRAINT "org_structure_version_employee_position_assignments_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "org_structure_version_employee_job_assignments" ADD CONSTRAINT "org_structure_version_employee_job_assignments_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;