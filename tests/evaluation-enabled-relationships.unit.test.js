import assert from "node:assert/strict";
import test from "node:test";
import {
  assignmentPairKey,
  normalizeEnabledRelationships,
  resolveCycleEnabledRelationships,
} from "../src/modules/evaluations/evaluation-enabled-relationships.service.js";

test("normalizeEnabledRelationships dedupes and validates", () => {
  assert.deepEqual(
    normalizeEnabledRelationships(["TOP_DOWN", "PEER", "PEER"]),
    ["TOP_DOWN", "PEER"],
  );
});

test("assignmentPairKey scopes duplicates per relationship", () => {
  const shared = {
    evaluateeEmployeeId: "e1",
    evaluatorEmployeeId: "v1",
  };
  assert.notEqual(
    assignmentPairKey({ relationship: "TOP_DOWN", ...shared }),
    assignmentPairKey({ relationship: "PEER", ...shared }),
  );
});

test("resolveCycleEnabledRelationships falls back to assignments", () => {
  assert.deepEqual(
    resolveCycleEnabledRelationships(null, ["BOTTOM_UP", "PEER"]),
    ["BOTTOM_UP", "PEER"],
  );
});