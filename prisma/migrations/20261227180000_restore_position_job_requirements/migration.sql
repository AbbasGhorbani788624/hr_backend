-- Restore operational position↔job structural intervals (dropped in 20261224193000).
-- Snapshot activation writes here; distinct from assignment-derived links.

CREATE TABLE IF NOT EXISTS "position_job_requirements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "required_experience" INTEGER,
    "allocation_percentage" DECIMAL(10,2),
    "description" TEXT,

    CONSTRAINT "position_job_requirements_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "position_job_requirements_company_id_position_id_idx"
    ON "position_job_requirements"("company_id", "position_id");

CREATE INDEX IF NOT EXISTS "position_job_requirements_company_id_position_id_job_id_val_idx"
    ON "position_job_requirements"("company_id", "position_id", "job_id", "valid_from");

CREATE INDEX IF NOT EXISTS "position_job_requirements_job_id_idx"
    ON "position_job_requirements"("job_id");

ALTER TABLE "position_job_requirements" DROP CONSTRAINT IF EXISTS "position_job_requirements_position_id_company_id_fkey";
ALTER TABLE "position_job_requirements" ADD CONSTRAINT "position_job_requirements_position_id_company_id_fkey"
    FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "position_job_requirements" DROP CONSTRAINT IF EXISTS "position_job_requirements_job_id_company_id_fkey";
ALTER TABLE "position_job_requirements" ADD CONSTRAINT "position_job_requirements_job_id_company_id_fkey"
    FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;