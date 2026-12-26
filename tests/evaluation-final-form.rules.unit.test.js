import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getFinalFormSubmitterRole,
  isUnitDelegatedTopDownAssignment,
  resolveFinalFormPolicy,
} from "../src/modules/evaluations/evaluation-final-form.rules.js";
import { UNIT_DELEGATED_ASSIGNMENT_SOURCE } from "../src/modules/evaluations/evaluation-cycle-participant-primary.js";

test("TOP_DOWN with internal evaluator: final submitter is evaluator", () => {
  assert.equal(
    getFinalFormSubmitterRole({
      relationship: "TOP_DOWN",
      orgSnapshot: null,
      evaluatorEmployeeId: "ev-1",
    }),
    "EVALUATOR",
  );
});

test("TOP_DOWN without internal evaluator: final submitter is evaluatee", () => {
  assert.equal(
    getFinalFormSubmitterRole({ relationship: "TOP_DOWN", orgSnapshot: null }),
    "EVALUATEE",
  );
});

test("UNIT_DELEGATED TOP_DOWN final form submitter is evaluator", () => {
  const assignment = {
    relationship: "TOP_DOWN",
    orgSnapshot: { assignmentSource: UNIT_DELEGATED_ASSIGNMENT_SOURCE },
    evaluatorEmployeeId: "ev-1",
  };
  assert.equal(isUnitDelegatedTopDownAssignment(assignment), true);
  assert.equal(getFinalFormSubmitterRole(assignment), "EVALUATOR");
  const policy = resolveFinalFormPolicy(assignment);
  assert.equal(policy.formStrategy, "GOAL_DERIVED");
  assert.equal(policy.submitterRole, "EVALUATOR");
});

test("PEER final form uses admin template and evaluator submitter", () => {
  assert.equal(getFinalFormSubmitterRole({ relationship: "PEER" }), "EVALUATOR");
  const policy = resolveFinalFormPolicy({
    relationship: "PEER",
    evaluatorEmployeeId: "ev-1",
  });
  assert.equal(policy.formStrategy, "ADMIN_TEMPLATE");
  assert.equal(policy.usesChatFinalForm, true);
});

test("external-only evaluator does not use unified final chat", () => {
  const policy = resolveFinalFormPolicy({
    relationship: "PEER",
    evaluatorExternalContactId: "ext-1",
    evaluatorEmployeeId: null,
  });
  assert.equal(policy.usesChatFinalForm, false);
});