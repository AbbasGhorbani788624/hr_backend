-- Evaluation 360 phase 2: admin form templates, questions, immutable snapshots

CREATE TYPE "EvaluationFormTemplateStatus" AS ENUM (
  'DRAFT',
  'PUBLISHED',
  'ARCHIVED'
);

CREATE TYPE "EvaluationFormQuestionType" AS ENUM (
  'TEXT',
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'YES_NO',
  'RATING_SCALE'
);

CREATE TYPE "EvaluationFormSnapshotKind" AS ENUM (
  'FINAL_EVALUATION',
  'SELF_ASSESSMENT'
);

CREATE TYPE "EvaluationFormSource" AS ENUM (
  'ADMIN_DEFINED',
  'AI_GENERATED'
);

CREATE TABLE "evaluation_form_templates" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "relationship" "EvaluationRelationship" NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'قالب ارزیابی',
  "status" "EvaluationFormTemplateStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER,
  "published_at" TIMESTAMP(3),
  "archived_at" TIMESTAMP(3),
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_form_templates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_form_questions" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "template_id" UUID NOT NULL,
  "sort_order" INTEGER NOT NULL,
  "question_type" "EvaluationFormQuestionType" NOT NULL,
  "prompt" TEXT NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT true,
  "config" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "evaluation_form_questions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evaluation_form_snapshots" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "kind" "EvaluationFormSnapshotKind" NOT NULL,
  "form_source" "EvaluationFormSource" NOT NULL,
  "template_id" UUID,
  "template_version" INTEGER,
  "schema" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "evaluation_form_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_form_templates_id_company_id_key"
  ON "evaluation_form_templates"("id", "company_id");

CREATE INDEX "evaluation_form_templates_company_relationship_status_idx"
  ON "evaluation_form_templates"("company_id", "relationship", "status");

CREATE UNIQUE INDEX "evaluation_form_templates_one_published_per_relationship"
  ON "evaluation_form_templates"("company_id", "relationship")
  WHERE "status" = 'PUBLISHED';

CREATE UNIQUE INDEX "evaluation_form_questions_id_company_id_key"
  ON "evaluation_form_questions"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_form_questions_company_template_sort_key"
  ON "evaluation_form_questions"("company_id", "template_id", "sort_order");

CREATE INDEX "evaluation_form_questions_company_template_idx"
  ON "evaluation_form_questions"("company_id", "template_id");

CREATE UNIQUE INDEX "evaluation_form_snapshots_id_company_id_key"
  ON "evaluation_form_snapshots"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_form_snapshots_company_assignment_kind_key"
  ON "evaluation_form_snapshots"("company_id", "assignment_id", "kind");

CREATE INDEX "evaluation_form_snapshots_company_template_idx"
  ON "evaluation_form_snapshots"("company_id", "template_id");

ALTER TABLE "evaluation_form_templates"
  ADD CONSTRAINT "evaluation_form_templates_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_form_templates"
  ADD CONSTRAINT "evaluation_form_templates_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_form_questions"
  ADD CONSTRAINT "evaluation_form_questions_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_form_questions"
  ADD CONSTRAINT "evaluation_form_questions_template_id_company_id_fkey"
  FOREIGN KEY ("template_id", "company_id")
  REFERENCES "evaluation_form_templates"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_form_snapshots"
  ADD CONSTRAINT "evaluation_form_snapshots_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_form_snapshots"
  ADD CONSTRAINT "evaluation_form_snapshots_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_form_snapshots"
  ADD CONSTRAINT "evaluation_form_snapshots_template_id_company_id_fkey"
  FOREIGN KEY ("template_id", "company_id")
  REFERENCES "evaluation_form_templates"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_form_templates"
  ADD CONSTRAINT "evaluation_form_templates_relationship_not_top_down"
  CHECK ("relationship" <> 'TOP_DOWN');

CREATE OR REPLACE FUNCTION prevent_evaluation_form_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'evaluation_form_snapshots are immutable';
END;
$$;

CREATE TRIGGER evaluation_form_snapshots_immutable
  BEFORE UPDATE OR DELETE ON "evaluation_form_snapshots"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_evaluation_form_snapshot_mutation();