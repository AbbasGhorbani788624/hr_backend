-- Phase 2: Combined scoring columns and constraints (separate migration / transaction).

ALTER TABLE "evaluation_cycles"
  ADD COLUMN IF NOT EXISTS "combined_scoring_enabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "evaluation_cycles"
  ADD COLUMN IF NOT EXISTS "combined_performance_weight" DECIMAL(10, 2);

ALTER TABLE "evaluation_cycles"
  ADD COLUMN IF NOT EXISTS "combined_competency_weight" DECIMAL(10, 2);

ALTER TABLE "evaluation_cycles"
  DROP CONSTRAINT IF EXISTS "evaluation_cycles_combined_scoring_category_check";

ALTER TABLE "evaluation_cycles"
  ADD CONSTRAINT "evaluation_cycles_combined_scoring_category_check"
  CHECK (NOT "combined_scoring_enabled" OR "evaluation_category" = 'COMBINED');

ALTER TABLE "evaluation_cycles"
  DROP CONSTRAINT IF EXISTS "evaluation_cycles_combined_scoring_weights_check";

ALTER TABLE "evaluation_cycles"
  ADD CONSTRAINT "evaluation_cycles_combined_scoring_weights_check"
  CHECK (
    (
      NOT "combined_scoring_enabled"
      AND "combined_performance_weight" IS NULL
      AND "combined_competency_weight" IS NULL
    )
    OR (
      "combined_scoring_enabled"
      AND "evaluation_category" = 'COMBINED'
      AND "combined_performance_weight" IS NOT NULL
      AND "combined_competency_weight" IS NOT NULL
      AND ("combined_performance_weight" + "combined_competency_weight") = 1
    )
  );