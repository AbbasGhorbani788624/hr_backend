-- Backfill: یک نسخه رسمی (PUBLISHED) per company؛ بقیه PUBLISHED → SUPERSEDED.
-- valid_to = valid_from نسخه جایگزین (پایان غیرشامل اعتبار رسمی — هم‌راستا با date-interval).

-- 1) شرکت‌های با published_org_structure_version_id: سایر PUBLISHED همان شرکت
UPDATE "org_structure_versions" AS old_v
SET
  "status" = 'SUPERSEDED',
  "valid_to" = new_v."valid_from"
FROM "companies" c
INNER JOIN "org_structure_versions" new_v ON new_v."id" = c."published_org_structure_version_id"
WHERE old_v."company_id" = c."id"
  AND old_v."status" = 'PUBLISHED'
  AND old_v."id" <> new_v."id"
  AND new_v."valid_from" IS NOT NULL;

-- 2) شرکت بدون اشاره published ولی چند PUBLISHED: نگه‌داشتن بالاترین version_number
WITH "canonical" AS (
  SELECT DISTINCT ON ("company_id")
    "id",
    "company_id",
    "valid_from"
  FROM "org_structure_versions"
  WHERE "status" = 'PUBLISHED'
  ORDER BY "company_id", "version_number" DESC
),
"to_supersede" AS (
  SELECT v."id", c."valid_from" AS "replacement_valid_from"
  FROM "org_structure_versions" v
  INNER JOIN "canonical" c ON c."company_id" = v."company_id" AND v."id" <> c."id"
  WHERE v."status" = 'PUBLISHED'
    AND c."valid_from" IS NOT NULL
)
UPDATE "org_structure_versions" v
SET
  "status" = 'SUPERSEDED',
  "valid_to" = t."replacement_valid_from"
FROM "to_supersede" t
WHERE v."id" = t."id";

-- 3) پر کردن published_org_structure_version_id اگر null و هنوز PUBLISHED داریم
UPDATE "companies" c
SET "published_org_structure_version_id" = w."id"
FROM (
  SELECT DISTINCT ON ("company_id")
    "id",
    "company_id"
  FROM "org_structure_versions"
  WHERE "status" = 'PUBLISHED'
  ORDER BY "company_id", "version_number" DESC
) w
WHERE c."id" = w."company_id"
  AND c."published_org_structure_version_id" IS NULL;