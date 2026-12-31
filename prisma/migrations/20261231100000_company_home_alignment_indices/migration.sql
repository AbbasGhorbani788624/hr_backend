ALTER TABLE "companies"
ADD COLUMN "home_alignment_person_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "home_alignment_unit_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "home_alignment_organization_percent" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "companies"
ADD CONSTRAINT "companies_home_alignment_person_percent_check"
  CHECK ("home_alignment_person_percent" >= 0 AND "home_alignment_person_percent" <= 100),
ADD CONSTRAINT "companies_home_alignment_unit_percent_check"
  CHECK ("home_alignment_unit_percent" >= 0 AND "home_alignment_unit_percent" <= 100),
ADD CONSTRAINT "companies_home_alignment_organization_percent_check"
  CHECK ("home_alignment_organization_percent" >= 0 AND "home_alignment_organization_percent" <= 100);