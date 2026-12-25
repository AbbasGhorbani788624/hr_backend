import assert from "node:assert/strict";
import { test } from "node:test";
import { getFinalFormSubmitterRole } from "../src/modules/evaluations/evaluation-final-form.rules.js";
import { assignmentRequiresExternalSubmitter } from "../src/modules/evaluations/evaluation-final-form.rules.js";
import { UNIT_DELEGATED_ASSIGNMENT_SOURCE } from "../src/modules/evaluations/evaluation-cycle-participant-primary.js";

const matrix = [
  {
    relationship: "TOP_DOWN",
    orgSnapshot: null,
    snapshot: "GOAL_DERIVED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "TOP_DOWN",
    orgSnapshot: { assignmentSource: UNIT_DELEGATED_ASSIGNMENT_SOURCE },
    snapshot: "GOAL_DERIVED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "BOTTOM_UP",
    orgSnapshot: null,
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "PEER",
    orgSnapshot: null,
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "INTERNAL_CUSTOMER",
    orgSnapshot: null,
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: false,
  },
  {
    relationship: "EXTERNAL_CUSTOMER",
    orgSnapshot: null,
    snapshot: "ADMIN_DEFINED",
    submitter: "EVALUATOR",
    external: true,
  },
];

for (const row of matrix) {
  test(`relationship ${row.relationship} submitter rules`, () => {
    const assignment = {
      relationship: row.relationship,
      orgSnapshot: row.orgSnapshot,
      evaluatorExternalContactId: row.external ? "ext-1" : null,
      evaluatorEmployeeId: row.external ? null : "emp-1",
    };
    assert.equal(getFinalFormSubmitterRole(assignment), row.submitter);
    assert.equal(assignmentRequiresExternalSubmitter(assignment), row.external);
  });
}