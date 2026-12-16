DROP INDEX IF EXISTS "evaluation_assignments_company_id_cycle_id_evaluatee_employee_key";

CREATE UNIQUE INDEX "evaluation_assignments_cycle_evaluatee_evaluator_key"
ON "evaluation_assignments"("company_id", "cycle_id", "evaluatee_employee_id", "evaluator_employee_id");

CREATE UNIQUE INDEX "evaluation_assignments_cycle_evaluatee_external_key"
ON "evaluation_assignments"("company_id", "cycle_id", "evaluatee_employee_id", "evaluator_external_contact_id");
