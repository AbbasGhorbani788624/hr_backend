-- Phase 5: Department organizational levels, department level FK, work department on assignments

CREATE TABLE "department_organizational_levels" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "rank" INTEGER NOT NULL,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "department_organizational_levels_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "department_organizational_levels_company_id_code_key"
  ON "department_organizational_levels"("company_id", "code");

CREATE UNIQUE INDEX "department_organizational_levels_company_id_rank_key"
  ON "department_organizational_levels"("company_id", "rank");

CREATE UNIQUE INDEX "department_organizational_levels_id_company_id_key"
  ON "department_organizational_levels"("id", "company_id");

CREATE INDEX "department_organizational_levels_company_id_is_active_idx"
  ON "department_organizational_levels"("company_id", "is_active");

ALTER TABLE "departments"
  ADD COLUMN "organizational_level_id" UUID;

CREATE INDEX "departments_organizational_level_id_company_id_idx"
  ON "departments"("organizational_level_id", "company_id");

ALTER TABLE "employee_position_assignments"
  ADD COLUMN "work_department_id" UUID;

CREATE INDEX "employee_position_assignments_work_department_id_company_id_idx"
  ON "employee_position_assignments"("work_department_id", "company_id");

ALTER TABLE "department_organizational_levels"
  ADD CONSTRAINT "department_organizational_levels_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "departments"
  ADD CONSTRAINT "departments_organizational_level_id_company_id_fkey"
  FOREIGN KEY ("organizational_level_id", "company_id")
  REFERENCES "department_organizational_levels"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "employee_position_assignments"
  ADD CONSTRAINT "employee_position_assignments_work_department_id_company_id_fkey"
  FOREIGN KEY ("work_department_id", "company_id")
  REFERENCES "departments"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;