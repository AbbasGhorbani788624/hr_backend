-- Phase 3: Performance goal definitions & alignments

CREATE TYPE "PerformanceGoalDefinitionStatus" AS ENUM (
  'DRAFT',
  'PENDING_APPROVAL',
  'ACTIVE',
  'SUPERSEDED',
  'ARCHIVED'
);

CREATE TYPE "GoalAlignmentType" AS ENUM ('VERTICAL', 'HORIZONTAL');

CREATE TABLE "performance_goal_definitions" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "profile_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "measurement_method" TEXT,
  "target_value" DECIMAL(18, 4),
  "unit" TEXT,
  "weight" DECIMAL(10, 2),
  "priority" INTEGER,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "source" "EntityProfileContentSource" NOT NULL,
  "status" "PerformanceGoalDefinitionStatus" NOT NULL DEFAULT 'DRAFT',
  "created_by" UUID NOT NULL,
  "approved_by" UUID,
  "approved_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "performance_goal_definitions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "goal_alignments" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "from_definition_id" UUID NOT NULL,
  "to_definition_id" UUID NOT NULL,
  "alignment_type" "GoalAlignmentType" NOT NULL,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "goal_alignments_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "performance_goals"
  ADD COLUMN "goal_definition_id" UUID,
  ADD COLUMN "definition_snapshot" JSONB;

CREATE UNIQUE INDEX "performance_goal_definitions_id_company_id_key"
  ON "performance_goal_definitions"("id", "company_id");

CREATE INDEX "performance_goal_definitions_profile_id_status_idx"
  ON "performance_goal_definitions"("profile_id", "status");

CREATE INDEX "performance_goal_definitions_company_id_status_idx"
  ON "performance_goal_definitions"("company_id", "status");

CREATE INDEX "performance_goal_definitions_created_by_idx"
  ON "performance_goal_definitions"("created_by");

CREATE INDEX "performance_goal_definitions_approved_by_idx"
  ON "performance_goal_definitions"("approved_by");

CREATE UNIQUE INDEX "goal_alignments_company_from_to_type_key"
  ON "goal_alignments"(
    "company_id",
    "from_definition_id",
    "to_definition_id",
    "alignment_type"
  );

CREATE INDEX "goal_alignments_from_definition_id_idx"
  ON "goal_alignments"("from_definition_id");

CREATE INDEX "goal_alignments_to_definition_id_idx"
  ON "goal_alignments"("to_definition_id");

CREATE INDEX "goal_alignments_created_by_idx"
  ON "goal_alignments"("created_by");

CREATE INDEX "performance_goals_goal_definition_id_idx"
  ON "performance_goals"("goal_definition_id");

ALTER TABLE "performance_goal_definitions"
  ADD CONSTRAINT "performance_goal_definitions_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "performance_goal_definitions"
  ADD CONSTRAINT "performance_goal_definitions_profile_company_fkey"
  FOREIGN KEY ("profile_id", "company_id")
  REFERENCES "entity_profiles"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "performance_goal_definitions"
  ADD CONSTRAINT "performance_goal_definitions_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "performance_goal_definitions"
  ADD CONSTRAINT "performance_goal_definitions_approved_by_fkey"
  FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "goal_alignments"
  ADD CONSTRAINT "goal_alignments_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "goal_alignments"
  ADD CONSTRAINT "goal_alignments_from_definition_fkey"
  FOREIGN KEY ("from_definition_id", "company_id")
  REFERENCES "performance_goal_definitions"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "goal_alignments"
  ADD CONSTRAINT "goal_alignments_to_definition_fkey"
  FOREIGN KEY ("to_definition_id", "company_id")
  REFERENCES "performance_goal_definitions"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "goal_alignments"
  ADD CONSTRAINT "goal_alignments_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "performance_goals"
  ADD CONSTRAINT "performance_goals_goal_definition_fkey"
  FOREIGN KEY ("goal_definition_id", "company_id")
  REFERENCES "performance_goal_definitions"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "goal_alignments"
  ADD CONSTRAINT "goal_alignments_distinct_ends_check"
  CHECK ("from_definition_id" <> "to_definition_id");