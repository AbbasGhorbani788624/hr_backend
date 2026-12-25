-- گسترش Snapshot بازه‌ای facetهای پست برای هم‌ترازی با جداول جاری
ALTER TABLE "position_responsibility_intervals"
ADD COLUMN "expected_result" TEXT,
ADD COLUMN "measurement_method" TEXT,
ADD COLUMN "weight" DECIMAL(10, 2);

ALTER TABLE "position_authority_intervals"
ADD COLUMN "limit_value" DECIMAL(18, 4);

ALTER TABLE "position_condition_intervals"
ADD COLUMN "priority" INTEGER;

-- تکمیل بازه‌های قبلی از ردیف جاری (بدون دست‌زدن به valid_from گذشته)
UPDATE "position_responsibility_intervals" AS i
SET
  "expected_result" = r."expected_result",
  "measurement_method" = r."measurement_method",
  "weight" = r."weight"
FROM "position_responsibilities" AS r
WHERE i."responsibility_id" = r."id";

UPDATE "position_authority_intervals" AS i
SET "limit_value" = a."limit_value"
FROM "position_authorities" AS a
WHERE i."authority_id" = a."id";

UPDATE "position_condition_intervals" AS i
SET "priority" = c."priority"
FROM "position_conditions" AS c
WHERE i."condition_id" = c."id";

-- facetهایی که هرگز بازه نداشتند: یک بازهٔ اولیه تقریبی (تاریخ پست، نه تاریخ واقعی ویرایش‌ها)
INSERT INTO "position_responsibility_intervals" (
  "id", "company_id", "position_id", "responsibility_id", "title", "description",
  "importance", "expected_result", "measurement_method", "weight", "status", "valid_from"
)
SELECT
  gen_random_uuid(),
  p."company_id",
  r."position_id",
  r."id",
  r."title",
  r."description",
  r."importance",
  r."expected_result",
  r."measurement_method",
  r."weight",
  r."status",
  ((p."created_at" AT TIME ZONE 'UTC')::date)
FROM "position_responsibilities" r
JOIN "positions" p ON p."id" = r."position_id"
WHERE NOT EXISTS (
  SELECT 1 FROM "position_responsibility_intervals" i WHERE i."responsibility_id" = r."id"
);

INSERT INTO "position_authority_intervals" (
  "id", "company_id", "position_id", "authority_id", "title", "description",
  "authority_type", "limit_value", "status", "valid_from"
)
SELECT
  gen_random_uuid(),
  p."company_id",
  a."position_id",
  a."id",
  a."title",
  a."description",
  a."authority_type",
  a."limit_value",
  a."status",
  ((p."created_at" AT TIME ZONE 'UTC')::date)
FROM "position_authorities" a
JOIN "positions" p ON p."id" = a."position_id"
WHERE NOT EXISTS (
  SELECT 1 FROM "position_authority_intervals" i WHERE i."authority_id" = a."id"
);

INSERT INTO "position_condition_intervals" (
  "id", "company_id", "position_id", "condition_id", "condition_type", "title",
  "description", "minimum_value", "is_mandatory", "priority", "valid_from"
)
SELECT
  gen_random_uuid(),
  p."company_id",
  c."position_id",
  c."id",
  c."condition_type",
  c."title",
  c."description",
  c."minimum_value",
  c."is_mandatory",
  c."priority",
  ((p."created_at" AT TIME ZONE 'UTC')::date)
FROM "position_conditions" c
JOIN "positions" p ON p."id" = c."position_id"
WHERE NOT EXISTS (
  SELECT 1 FROM "position_condition_intervals" i WHERE i."condition_id" = c."id"
);