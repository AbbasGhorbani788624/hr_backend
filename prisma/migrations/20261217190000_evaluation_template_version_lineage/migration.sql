BEGIN;

ALTER TABLE "evaluation_form_templates"
  ADD COLUMN "source_template_id" UUID;

ALTER TABLE "evaluation_form_templates"
  ADD CONSTRAINT "evaluation_form_templates_source_template_id_fkey"
  FOREIGN KEY ("source_template_id")
  REFERENCES "evaluation_form_templates"("id")
  ON DELETE SET NULL
  ON UPDATE RESTRICT;

CREATE INDEX "evaluation_form_templates_source_template_id_idx"
  ON "evaluation_form_templates"("source_template_id");

WITH duplicate_versions AS (
  SELECT
    "id",
    "company_id",
    "relationship",
    "version",
    "created_at",
    ROW_NUMBER() OVER (
      PARTITION BY "company_id", "relationship", "version"
      ORDER BY "created_at", "id"
    ) AS duplicate_rank
  FROM "evaluation_form_templates"
  WHERE "version" IS NOT NULL
),
version_offsets AS (
  SELECT "company_id", "relationship", MAX("version") AS max_version
  FROM "evaluation_form_templates"
  GROUP BY "company_id", "relationship"
),
reassigned_versions AS (
  SELECT
    duplicate_versions."id",
    version_offsets.max_version
      + ROW_NUMBER() OVER (
          PARTITION BY duplicate_versions."company_id", duplicate_versions."relationship"
          ORDER BY duplicate_versions."version", duplicate_versions."created_at", duplicate_versions."id"
        ) AS new_version
  FROM duplicate_versions
  JOIN version_offsets
    ON version_offsets."company_id" = duplicate_versions."company_id"
   AND version_offsets."relationship" = duplicate_versions."relationship"
  WHERE duplicate_versions.duplicate_rank > 1
)
UPDATE "evaluation_form_templates" AS template
SET "version" = reassigned_versions.new_version
FROM reassigned_versions
WHERE template."id" = reassigned_versions."id";

CREATE UNIQUE INDEX "evaluation_form_templates_company_id_relationship_version_key"
  ON "evaluation_form_templates"("company_id", "relationship", "version");

COMMIT;
