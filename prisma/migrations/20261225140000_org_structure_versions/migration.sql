-- CreateEnum
CREATE TYPE "OrgStructureVersionStatus" AS ENUM ('PROPOSED', 'APPROVED', 'PUBLISHED', 'SUPERSEDED', 'ARCHIVED');

CREATE TYPE "OrgStructureVersionSource" AS ENUM ('LIVE_STRUCTURE', 'BASE_VERSION');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN "current_org_structure_version_id" UUID;

CREATE UNIQUE INDEX "companies_current_org_structure_version_id_key" ON "companies"("current_org_structure_version_id");

-- CreateTable
CREATE TABLE "org_structure_versions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "OrgStructureVersionStatus" NOT NULL DEFAULT 'PROPOSED',
    "source_kind" "OrgStructureVersionSource" NOT NULL,
    "capture_as_of_date" DATE NOT NULL,
    "valid_from" DATE,
    "valid_to" DATE,
    "resolution_reference" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,
    "approved_at" TIMESTAMP(3),
    "approved_by" UUID,
    "published_at" TIMESTAMP(3),
    "base_version_id" UUID,

    CONSTRAINT "org_structure_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_org_levels" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL,

    CONSTRAINT "org_structure_version_org_levels_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_departments" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "parent_entity_id" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "mission" TEXT,
    "process" TEXT,
    "supplementary_description" TEXT,
    "org_level_entity_id" UUID,
    "org_level_name" TEXT,
    "org_level_code" TEXT,
    "org_level_rank" INTEGER,
    "manager_position_entity_id" UUID,
    "unit_role" "DepartmentUnitRole",
    "is_sales_unit" BOOLEAN NOT NULL,
    "status" "ActiveStatus" NOT NULL,

    CONSTRAINT "org_structure_version_departments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_positions" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "department_entity_id" UUID,
    "department_name" TEXT,
    "title" TEXT NOT NULL,
    "position_code" TEXT NOT NULL,
    "purpose" TEXT,
    "description" TEXT,
    "position_type" "PositionType",
    "management_level" "ManagementLevel",
    "capacity" INTEGER NOT NULL,
    "is_managerial" BOOLEAN NOT NULL,
    "status" "ActiveStatus" NOT NULL,
    "responsibilities" JSONB,
    "authorities" JSONB,
    "conditions" JSONB,

    CONSTRAINT "org_structure_version_positions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_position_relations" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "parent_position_entity_id" UUID NOT NULL,
    "child_position_entity_id" UUID NOT NULL,
    "parent_position_title" TEXT NOT NULL,
    "child_position_title" TEXT NOT NULL,
    "relation_type" "PositionRelationType" NOT NULL,
    "is_primary" BOOLEAN NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" "ActiveStatus" NOT NULL,

    CONSTRAINT "org_structure_version_position_relations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_job_families" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "parent_entity_id" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "status" "ActiveStatus" NOT NULL,

    CONSTRAINT "org_structure_version_job_families_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_job_levels" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "rank" INTEGER NOT NULL,
    "description" TEXT,

    CONSTRAINT "org_structure_version_job_levels_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_jobs" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_id" UUID NOT NULL,
    "job_family_entity_id" UUID,
    "job_family_name" TEXT,
    "job_level_entity_id" UUID,
    "job_level_name" TEXT,
    "parent_job_entity_id" UUID,
    "title" TEXT NOT NULL,
    "code" TEXT,
    "purpose" TEXT,
    "supplementary_description" TEXT,
    "qualification_conditions" TEXT,
    "status" "ActiveStatus" NOT NULL,

    CONSTRAINT "org_structure_version_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "org_structure_version_position_job_links" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_entity_id" UUID NOT NULL,
    "job_entity_id" UUID NOT NULL,
    "position_title" TEXT NOT NULL,
    "job_title" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "employee_count_at_capture" INTEGER NOT NULL,

    CONSTRAINT "org_structure_version_position_job_links_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE UNIQUE INDEX "org_structure_versions_company_id_version_number_key" ON "org_structure_versions"("company_id", "version_number");
CREATE UNIQUE INDEX "org_structure_versions_id_company_id_key" ON "org_structure_versions"("id", "company_id");
CREATE INDEX "org_structure_versions_company_id_status_idx" ON "org_structure_versions"("company_id", "status");
CREATE INDEX "org_structure_versions_company_id_created_at_idx" ON "org_structure_versions"("company_id", "created_at");

CREATE INDEX "org_structure_version_org_levels_version_id_idx" ON "org_structure_version_org_levels"("version_id");
CREATE INDEX "org_structure_version_org_levels_company_id_version_id_idx" ON "org_structure_version_org_levels"("company_id", "version_id");

CREATE INDEX "org_structure_version_departments_version_id_idx" ON "org_structure_version_departments"("version_id");
CREATE INDEX "org_structure_version_departments_company_id_version_id_idx" ON "org_structure_version_departments"("company_id", "version_id");

CREATE INDEX "org_structure_version_positions_version_id_idx" ON "org_structure_version_positions"("version_id");
CREATE INDEX "org_structure_version_positions_company_id_version_id_idx" ON "org_structure_version_positions"("company_id", "version_id");

CREATE INDEX "org_structure_version_position_relations_version_id_idx" ON "org_structure_version_position_relations"("version_id");
CREATE INDEX "org_structure_version_job_families_version_id_idx" ON "org_structure_version_job_families"("version_id");
CREATE INDEX "org_structure_version_job_levels_version_id_idx" ON "org_structure_version_job_levels"("version_id");
CREATE INDEX "org_structure_version_jobs_version_id_idx" ON "org_structure_version_jobs"("version_id");
CREATE INDEX "org_structure_version_position_job_links_version_id_idx" ON "org_structure_version_position_job_links"("version_id");

-- ForeignKeys
ALTER TABLE "companies" ADD CONSTRAINT "companies_current_org_structure_version_id_fkey" FOREIGN KEY ("current_org_structure_version_id") REFERENCES "org_structure_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "org_structure_versions" ADD CONSTRAINT "org_structure_versions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "org_structure_versions" ADD CONSTRAINT "org_structure_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "org_structure_versions" ADD CONSTRAINT "org_structure_versions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "org_structure_versions" ADD CONSTRAINT "org_structure_versions_base_version_id_fkey" FOREIGN KEY ("base_version_id") REFERENCES "org_structure_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "org_structure_version_org_levels" ADD CONSTRAINT "org_structure_version_org_levels_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "org_structure_version_departments" ADD CONSTRAINT "org_structure_version_departments_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "org_structure_version_positions" ADD CONSTRAINT "org_structure_version_positions_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "org_structure_version_position_relations" ADD CONSTRAINT "org_structure_version_position_relations_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "org_structure_version_job_families" ADD CONSTRAINT "org_structure_version_job_families_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "org_structure_version_job_levels" ADD CONSTRAINT "org_structure_version_job_levels_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "org_structure_version_jobs" ADD CONSTRAINT "org_structure_version_jobs_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "org_structure_version_position_job_links" ADD CONSTRAINT "org_structure_version_position_job_links_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;