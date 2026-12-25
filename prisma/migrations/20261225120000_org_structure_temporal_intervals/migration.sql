-- Org structure temporal intervals (SCD type 2). valid_from inclusive, valid_to exclusive.

CREATE TABLE "department_structure_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "parent_id" UUID,
    "organizational_level_id" UUID,
    "manager_position_id" UUID,
    "unit_role" "DepartmentUnitRole",
    "is_sales_unit" BOOLEAN NOT NULL,
    "status" "ActiveStatus" NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "department_structure_intervals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "department_structure_intervals_company_id_department_id_valid_from_idx"
ON "department_structure_intervals"("company_id", "department_id", "valid_from");
CREATE INDEX "department_structure_intervals_company_id_valid_from_valid_to_idx"
ON "department_structure_intervals"("company_id", "valid_from", "valid_to");
CREATE INDEX "department_structure_intervals_department_id_valid_from_idx"
ON "department_structure_intervals"("department_id", "valid_from");

ALTER TABLE "department_structure_intervals"
ADD CONSTRAINT "department_structure_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "department_structure_intervals"
ADD CONSTRAINT "department_structure_intervals_department_id_company_id_fkey"
FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "department_org_level_structure_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "level_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "department_org_level_structure_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "department_org_level_structure_intervals_company_id_level_id_valid_from_idx"
ON "department_org_level_structure_intervals"("company_id", "level_id", "valid_from");
ALTER TABLE "department_org_level_structure_intervals"
ADD CONSTRAINT "department_org_level_structure_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "department_org_level_structure_intervals"
ADD CONSTRAINT "department_org_level_structure_intervals_level_id_company_id_fkey"
FOREIGN KEY ("level_id", "company_id") REFERENCES "department_organizational_levels"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "job_family_structure_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_family_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "parent_id" UUID,
    "status" "ActiveStatus" NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "job_family_structure_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_family_structure_intervals_company_id_job_family_id_valid_from_idx"
ON "job_family_structure_intervals"("company_id", "job_family_id", "valid_from");
ALTER TABLE "job_family_structure_intervals"
ADD CONSTRAINT "job_family_structure_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "job_family_structure_intervals"
ADD CONSTRAINT "job_family_structure_intervals_job_family_id_company_id_fkey"
FOREIGN KEY ("job_family_id", "company_id") REFERENCES "job_families"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "job_level_structure_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_level_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "rank" INTEGER NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "job_level_structure_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_level_structure_intervals_company_id_job_level_id_valid_from_idx"
ON "job_level_structure_intervals"("company_id", "job_level_id", "valid_from");
ALTER TABLE "job_level_structure_intervals"
ADD CONSTRAINT "job_level_structure_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "job_level_structure_intervals"
ADD CONSTRAINT "job_level_structure_intervals_job_level_id_company_id_fkey"
FOREIGN KEY ("job_level_id", "company_id") REFERENCES "job_levels"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "job_structure_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "code" TEXT,
    "job_family_id" UUID,
    "job_level_id" UUID,
    "parent_job_id" UUID,
    "status" "ActiveStatus" NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "job_structure_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_structure_intervals_company_id_job_id_valid_from_idx"
ON "job_structure_intervals"("company_id", "job_id", "valid_from");
CREATE INDEX "job_structure_intervals_company_id_valid_from_valid_to_idx"
ON "job_structure_intervals"("company_id", "valid_from", "valid_to");
ALTER TABLE "job_structure_intervals"
ADD CONSTRAINT "job_structure_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "job_structure_intervals"
ADD CONSTRAINT "job_structure_intervals_job_id_company_id_fkey"
FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "position_structure_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "department_id" UUID,
    "title" TEXT NOT NULL,
    "position_code" TEXT NOT NULL,
    "purpose" TEXT,
    "description" TEXT,
    "position_type" "PositionType",
    "management_level" "ManagementLevel",
    "capacity" INTEGER NOT NULL,
    "is_managerial" BOOLEAN NOT NULL,
    "status" "ActiveStatus" NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "position_structure_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "position_structure_intervals_company_id_position_id_valid_from_idx"
ON "position_structure_intervals"("company_id", "position_id", "valid_from");
CREATE INDEX "position_structure_intervals_company_id_valid_from_valid_to_idx"
ON "position_structure_intervals"("company_id", "valid_from", "valid_to");
ALTER TABLE "position_structure_intervals"
ADD CONSTRAINT "position_structure_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "position_structure_intervals"
ADD CONSTRAINT "position_structure_intervals_position_id_company_id_fkey"
FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "position_responsibility_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "responsibility_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "importance" "ImportanceLevel" NOT NULL DEFAULT 'MEDIUM',
    "status" "ActiveStatus" NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "position_responsibility_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "position_responsibility_intervals_company_id_position_id_valid_from_idx"
ON "position_responsibility_intervals"("company_id", "position_id", "valid_from");
ALTER TABLE "position_responsibility_intervals"
ADD CONSTRAINT "position_responsibility_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "position_authority_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "authority_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "authority_type" "AuthorityType" NOT NULL,
    "status" "ActiveStatus" NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "position_authority_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "position_authority_intervals_company_id_position_id_valid_from_idx"
ON "position_authority_intervals"("company_id", "position_id", "valid_from");
ALTER TABLE "position_authority_intervals"
ADD CONSTRAINT "position_authority_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "position_condition_intervals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "condition_id" UUID NOT NULL,
    "condition_type" "PositionConditionType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "minimum_value" TEXT,
    "is_mandatory" BOOLEAN NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "position_condition_intervals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "position_condition_intervals_company_id_position_id_valid_from_idx"
ON "position_condition_intervals"("company_id", "position_id", "valid_from");
ALTER TABLE "position_condition_intervals"
ADD CONSTRAINT "position_condition_intervals_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill from current live rows (valid_to open-ended)

INSERT INTO "department_structure_intervals" (
    "id", "company_id", "department_id", "name", "parent_id", "organizational_level_id",
    "manager_position_id", "unit_role", "is_sales_unit", "status", "valid_from"
)
SELECT
    gen_random_uuid(),
    d."company_id",
    d."id",
    d."name",
    d."parent_id",
    d."organizational_level_id",
    d."manager_position_id",
    d."unit_role",
    d."is_sales_unit",
    d."status",
  ((d."created_at" AT TIME ZONE 'UTC')::date)
FROM "departments" d;

INSERT INTO "department_org_level_structure_intervals" (
    "id", "company_id", "level_id", "name", "code", "rank", "is_active", "valid_from"
)
SELECT
    gen_random_uuid(),
    l."company_id",
    l."id",
    l."name",
    l."code",
    l."rank",
    l."is_active",
  ((l."created_at" AT TIME ZONE 'UTC')::date)
FROM "department_organizational_levels" l;

INSERT INTO "job_family_structure_intervals" (
    "id", "company_id", "job_family_id", "name", "code", "parent_id", "status", "valid_from"
)
SELECT
    gen_random_uuid(),
    jf."company_id",
    jf."id",
    jf."name",
    jf."code",
    jf."parent_id",
    jf."status",
  (CURRENT_DATE)
FROM "job_families" jf;

INSERT INTO "job_level_structure_intervals" (
    "id", "company_id", "job_level_id", "name", "code", "rank", "valid_from"
)
SELECT
    gen_random_uuid(),
    jl."company_id",
    jl."id",
    jl."name",
    jl."code",
    jl."rank",
  (CURRENT_DATE)
FROM "job_levels" jl;

INSERT INTO "job_structure_intervals" (
    "id", "company_id", "job_id", "title", "code", "job_family_id", "job_level_id",
    "parent_job_id", "status", "valid_from"
)
SELECT
    gen_random_uuid(),
    j."company_id",
    j."id",
    j."title",
    j."code",
    j."job_family_id",
    j."job_level_id",
    j."parent_job_id",
    j."status",
  ((j."created_at" AT TIME ZONE 'UTC')::date)
FROM "jobs" j;

INSERT INTO "position_structure_intervals" (
    "id", "company_id", "position_id", "department_id", "title", "position_code", "purpose",
    "description", "position_type", "management_level", "capacity", "is_managerial", "status", "valid_from"
)
SELECT
    gen_random_uuid(),
    p."company_id",
    p."id",
    p."department_id",
    p."title",
    p."position_code",
    p."purpose",
    p."description",
    p."position_type",
    p."management_level",
    p."capacity",
    p."is_managerial",
    p."status",
  ((p."created_at" AT TIME ZONE 'UTC')::date)
FROM "positions" p;

INSERT INTO "position_responsibility_intervals" (
    "id", "company_id", "position_id", "responsibility_id", "title", "description",
    "importance", "status", "valid_from"
)
SELECT
    gen_random_uuid(),
    pos."company_id",
    r."position_id",
    r."id",
    r."title",
    r."description",
    r."importance",
    r."status",
  (CURRENT_DATE)
FROM "position_responsibilities" r
JOIN "positions" pos ON pos."id" = r."position_id";

INSERT INTO "position_authority_intervals" (
    "id", "company_id", "position_id", "authority_id", "title", "description",
    "authority_type", "status", "valid_from"
)
SELECT
    gen_random_uuid(),
    pos."company_id",
    a."position_id",
    a."id",
    a."title",
    a."description",
    a."authority_type",
    a."status",
  (CURRENT_DATE)
FROM "position_authorities" a
JOIN "positions" pos ON pos."id" = a."position_id";

INSERT INTO "position_condition_intervals" (
    "id", "company_id", "position_id", "condition_id", "condition_type", "title",
    "description", "minimum_value", "is_mandatory", "valid_from"
)
SELECT
    gen_random_uuid(),
    pos."company_id",
    c."position_id",
    c."id",
    c."condition_type",
    c."title",
    c."description",
    c."minimum_value",
    c."is_mandatory",
  (CURRENT_DATE)
FROM "position_conditions" c
JOIN "positions" pos ON pos."id" = c."position_id";