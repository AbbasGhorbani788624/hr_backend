import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildAnalysisIdempotencyKey,
  hashAnalysisInput,
} from "../src/modules/evaluations/evaluation-analysis-idempotency.js";

test("idempotency key is stable for same input", () => {
  const input = { assignmentId: "a", goals: [1] };
  const hash = hashAnalysisInput(input);
  const k1 = buildAnalysisIdempotencyKey({
    assignmentId: "a",
    kind: "FAIRNESS_REVIEW",
    inputHash: hash,
    promptVersion: "v1",
  });
  const k2 = buildAnalysisIdempotencyKey({
    assignmentId: "a",
    kind: "FAIRNESS_REVIEW",
    inputHash: hash,
    promptVersion: "v1",
  });
  assert.equal(k1, k2);
});

test("idempotency key changes when input changes", () => {
  const h1 = hashAnalysisInput({ x: 1 });
  const h2 = hashAnalysisInput({ x: 2 });
  assert.notEqual(h1, h2);
});