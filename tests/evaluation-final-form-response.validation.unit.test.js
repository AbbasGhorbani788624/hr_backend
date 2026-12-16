import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertSnapshotIsFinalEvaluation,
  validateFormSnapshotResponses,
} from "../src/modules/evaluations/evaluation-form-snapshot-response.validation.js";

const schema = {
  questions: [
    {
      id: "q1",
      questionType: "TEXT",
      prompt: "جمع‌بندی",
      required: true,
      config: {},
    },
  ],
};

test("assertSnapshotIsFinalEvaluation rejects SELF_ASSESSMENT", () => {
  assert.throws(
    () => assertSnapshotIsFinalEvaluation({ kind: "SELF_ASSESSMENT" }),
    (error) => error.code === "INVALID_SNAPSHOT_KIND",
  );
});

test("validateFormSnapshotResponses uses FINAL error code when configured", () => {
  assert.throws(
    () =>
      validateFormSnapshotResponses(schema, {}, {
        requiredErrorCode: "FINAL_FORM_ANSWER_REQUIRED",
      }),
    (error) => error.code === "FINAL_FORM_ANSWER_REQUIRED",
  );
});

test("validateFormSnapshotResponses accepts complete payload", () => {
  const out = validateFormSnapshotResponses(schema, { q1: "ok" });
  assert.equal(out.q1, "ok");
});