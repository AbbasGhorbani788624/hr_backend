-- تفکیک نسخه رسمی منتشرشده از نسخه عملیاتی ساختار

ALTER TABLE "companies"
  ADD COLUMN "operational_org_structure_version_id" UUID,
  ADD COLUMN "published_org_structure_version_id" UUID;

UPDATE "companies"
SET
  "operational_org_structure_version_id" = "current_org_structure_version_id",
  "published_org_structure_version_id" = "current_org_structure_version_id"
WHERE "current_org_structure_version_id" IS NOT NULL;

ALTER TABLE "org_structure_versions"
  ADD COLUMN "operational_applied_at" TIMESTAMP(3);

UPDATE "org_structure_versions" v
SET "operational_applied_at" = v."published_at"
FROM "companies" c
WHERE c."operational_org_structure_version_id" = v."id"
  AND v."status" IN ('PUBLISHED', 'SUPERSEDED')
  AND v."published_at" IS NOT NULL;

CREATE UNIQUE INDEX "companies_operational_org_structure_version_id_key"
  ON "companies"("operational_org_structure_version_id");

CREATE UNIQUE INDEX "companies_published_org_structure_version_id_key"
  ON "companies"("published_org_structure_version_id");

ALTER TABLE "companies"
  ADD CONSTRAINT "companies_operational_org_structure_version_id_fkey"
  FOREIGN KEY ("operational_org_structure_version_id") REFERENCES "org_structure_versions"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "companies"
  ADD CONSTRAINT "companies_published_org_structure_version_id_fkey"
  FOREIGN KEY ("published_org_structure_version_id") REFERENCES "org_structure_versions"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "companies" DROP CONSTRAINT IF EXISTS "companies_current_org_structure_version_id_fkey";
DROP INDEX IF EXISTS "companies_current_org_structure_version_id_key";
ALTER TABLE "companies" DROP COLUMN IF EXISTS "current_org_structure_version_id";