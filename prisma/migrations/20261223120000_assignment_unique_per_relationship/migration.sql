-- Allow the same evaluatee/evaluator pair under different evaluation relationships
-- within one cycle.

ALTER TABLE "evaluation_assignments" DROP CONSTRAINT IF EXISTS "evaluation_assignments_cycle_evaluatee_evaluator_key";
ALTER TABLE "evaluation_assignments" DROP CONSTRAINT IF EXISTS "evaluation_assignments_cycle_evaluatee_external_key";

CREATE UNIQUE INDEX "evaluation_assignments_cycle_rel_evaluatee_evaluator_key"
  ON "evaluation_assignments" ("company_id", "cycle_id", "relationship", "evaluatee_employee_id", "evaluator_employee_id")
  WHERE "evaluator_employee_id" IS NOT NULL AND "relationship" IS NOT NULL;

CREATE UNIQUE INDEX "evaluation_assignments_cycle_rel_evaluatee_external_key"
  ON "evaluation_assignments" ("company_id", "cycle_id", "relationship", "evaluatee_employee_id", "evaluator_external_contact_id")
  WHERE "evaluator_external_contact_id" IS NOT NULL AND "relationship" IS NOT NULL;