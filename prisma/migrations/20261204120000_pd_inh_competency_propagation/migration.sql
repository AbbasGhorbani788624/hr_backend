-- PD-INH-1: department competency propagation (metadata only; no line copy)

CREATE TYPE "DepartmentCompetencyPropagationScopeMode" AS ENUM (
  'DIRECT_POSITIONS',
  'SUBTREE_POSITIONS',
  'SELECTED_POSITIONS'
);

CREATE TYPE "DepartmentCompetencyPropagationStatus" AS ENUM (
  'ACTIVE',
  'CANCELLED'
);

CREATE TABLE "department_competency_propagations" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "department_id" UUID NOT NULL,
  "source_profile_id" UUID NOT NULL,
  "scope_mode" "DepartmentCompetencyPropagationScopeMode" NOT NULL,
  "include_future_positions" BOOLEAN NOT NULL DEFAULT true,
  "effective_from" DATE,
  "effective_to" DATE,
  "status" "DepartmentCompetencyPropagationStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "cancelled_at" TIMESTAMP(3),
  "cancelled_by" UUID,

  CONSTRAINT "department_competency_propagations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "department_competency_propagation_positions" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "propagation_id" UUID NOT NULL,
  "position_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "department_competency_propagation_positions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "department_competency_propagations_id_company_id_key"
  ON "department_competency_propagations"("id", "company_id");

CREATE INDEX "department_competency_propagations_company_id_department_id_status_idx"
  ON "department_competency_propagations"("company_id", "department_id", "status");

CREATE INDEX "department_competency_propagations_company_id_source_profile_id_status_idx"
  ON "department_competency_propagations"("company_id", "source_profile_id", "status");

CREATE INDEX "department_competency_propagations_company_id_status_scope_mode_idx"
  ON "department_competency_propagations"("company_id", "status", "scope_mode");

CREATE UNIQUE INDEX "department_competency_propagation_positions_propagation_id_position_id_key"
  ON "department_competency_propagation_positions"("propagation_id", "position_id");

CREATE UNIQUE INDEX "department_competency_propagation_positions_id_company_id_key"
  ON "department_competency_propagation_positions"("id", "company_id");

CREATE INDEX "department_competency_propagation_positions_company_id_position_id_idx"
  ON "department_competency_propagation_positions"("company_id", "position_id");

CREATE UNIQUE INDEX "department_competency_propagations_active_source_scope_key"
  ON "department_competency_propagations"("company_id", "department_id", "source_profile_id", "scope_mode")
  WHERE "status" = 'ACTIVE';

ALTER TABLE "department_competency_propagations"
  ADD CONSTRAINT "department_competency_propagations_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "department_competency_propagations"
  ADD CONSTRAINT "department_competency_propagations_department_id_company_id_fkey"
  FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "department_competency_propagations"
  ADD CONSTRAINT "department_competency_propagations_source_profile_id_company_id_fkey"
  FOREIGN KEY ("source_profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "department_competency_propagations"
  ADD CONSTRAINT "department_competency_propagations_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "department_competency_propagations"
  ADD CONSTRAINT "department_competency_propagations_cancelled_by_fkey"
  FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "department_competency_propagation_positions"
  ADD CONSTRAINT "department_competency_propagation_positions_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "department_competency_propagation_positions"
  ADD CONSTRAINT "department_competency_propagation_positions_propagation_id_company_id_fkey"
  FOREIGN KEY ("propagation_id", "company_id") REFERENCES "department_competency_propagations"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "department_competency_propagation_positions"
  ADD CONSTRAINT "department_competency_propagation_positions_position_id_company_id_fkey"
  FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

INSERT INTO "permissions" ("id", "code", "module", "action", "description")
VALUES
  (gen_random_uuid(), 'competency.propagation.read', 'competency', 'propagation.read', 'مشاهده تخصیص شایستگی واحد به پست'),
  (gen_random_uuid(), 'competency.propagation.write', 'competency', 'propagation.write', 'مدیریت تخصیص شایستگی واحد به پست'),
  (gen_random_uuid(), 'competency.effective.read', 'competency', 'effective.read', 'مشاهده پروفایل شایستگی مؤثر')
ON CONFLICT ("code") DO UPDATE SET
  "module" = EXCLUDED."module",
  "action" = EXCLUDED."action",
  "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "scope")
SELECT gen_random_uuid(), r.id, p.id, 'COMPANY'
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."company_id" IS NULL
  AND r."code" = 'COMPANY_ADMIN'
  AND p."code" IN (
    'competency.propagation.read',
    'competency.propagation.write',
    'competency.effective.read'
  )
ON CONFLICT ("role_id", "permission_id", "scope") DO NOTHING;