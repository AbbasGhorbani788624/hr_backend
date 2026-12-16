import assert from "node:assert/strict";
import { test } from "node:test";
import { getFinalFormSubmitterRole } from "../src/modules/evaluations/evaluation-final-form.rules.js";
import { assignmentRequiresExternalSubmitter } from "../src/modules/evaluations/evaluation-final-form.rules.js";

const matrix = [
  {
    relationship: "TOP_DOWN",
    snapshot: "AI_GENERATED",
    submitter: "EVALUATEE",
    external: false,
  },
  {
    relationship: "BOTTOM_UP",
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "PEER",
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "INTERNAL_CUSTOMER",
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "EXTERNAL_CUSTOMER",
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: true,
  },
];

for (const row of matrix) {
  test(`relationship ${row.relationship} submitter rules`, () => {
    assert.equal(getFinalFormSubmitterRole(row.relationship), row.submitter);
    const assignment = {
      relationship: row.relationship,
      evaluatorExternalContactId: row.external ? "ext-1" : null,
      evaluatorEmployeeId: row.external ? null : "emp-1",
    };
    assert.equal(assignmentRequiresExternalSubmitter(assignment), row.external);
  });
}