-- Remove ARCHIVED from evaluation form template lifecycle.
-- ARCHIVED rows become DRAFT; snapshots unchanged.

DROP INDEX IF EXISTS "evaluation_form_templates_one_published_per_relationship";
DROP INDEX IF EXISTS "evaluation_form_templates_company_relationship_status_idx";

ALTER TABLE "evaluation_form_templates"
  DROP COLUMN IF EXISTS "archived_at";

UPDATE "evaluation_form_templates"
SET "status" = 'DRAFT'
WHERE "status"::text = 'ARCHIVED';

ALTER TYPE "EvaluationFormTemplateStatus" RENAME TO "EvaluationFormTemplateStatus_old";

CREATE TYPE "EvaluationFormTemplateStatus" AS ENUM ('DRAFT', 'PUBLISHED');

ALTER TABLE "evaluation_form_templates"
  ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "evaluation_form_templates"
  ALTER COLUMN "status" TYPE "EvaluationFormTemplateStatus"
  USING ("status"::text::"EvaluationFormTemplateStatus");

ALTER TABLE "evaluation_form_templates"
  ALTER COLUMN "status" SET DEFAULT 'DRAFT';

DROP TYPE "EvaluationFormTemplateStatus_old";

CREATE INDEX "evaluation_form_templates_company_relationship_status_idx"
  ON "evaluation_form_templates"("company_id", "relationship", "status");

CREATE UNIQUE INDEX "evaluation_form_templates_one_published_per_relationship"
  ON "evaluation_form_templates"("company_id", "relationship")
  WHERE "status" = 'PUBLISHED';