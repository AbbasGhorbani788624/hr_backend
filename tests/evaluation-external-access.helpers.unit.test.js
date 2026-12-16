import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertGrantIsActive,
  assertGrantMatchesAssignment,
} from "../src/modules/evaluations/evaluation-external-access.helpers.js";
import { assertInternalUserMaySubmitFinalForm } from "../src/modules/evaluations/evaluation-final-form.rules.js";

const activeGrant = {
  assignmentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  revokedAt: null,
  expiresAt: new Date(Date.now() + 60_000),
};

test("assertGrantIsActive rejects expired grant", () => {
  assert.throws(
    () =>
      assertGrantIsActive(
        { ...activeGrant, expiresAt: new Date(Date.now() - 1_000) },
        new Date(),
      ),
    (error) => error.code === "EXTERNAL_ACCESS_EXPIRED",
  );
});

test("assertGrantIsActive rejects revoked grant", () => {
  assert.throws(
    () =>
      assertGrantIsActive(
        { ...activeGrant, revokedAt: new Date() },
        new Date(),
      ),
    (error) => error.code === "EXTERNAL_ACCESS_REVOKED",
  );
});

test("assertGrantMatchesAssignment rejects other assignment", () => {
  assert.throws(
    () => assertGrantMatchesAssignment(activeGrant, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
    (error) => error.code === "EXTERNAL_ACCESS_ASSIGNMENT_MISMATCH",
  );
});

test("internal user cannot submit when external evaluator is assigned", () => {
  assert.throws(
    () =>
      assertInternalUserMaySubmitFinalForm({
        evaluatorExternalContactId: "c1",
        evaluatorEmployeeId: null,
        relationship: "EXTERNAL_CUSTOMER",
      }),
    (error) => error.code === "EXTERNAL_SUBMITTER_REQUIRED",
  );
});