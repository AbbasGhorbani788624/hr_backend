import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertDistinctAlignmentEnds,
  assertWritableEntityProfile,
  wouldCreateAlignmentCycle,
  buildDefinitionSnapshot,
} from "../src/modules/goal-definitions/goal-definition.validation.js";

test("assertWritableEntityProfile rejects ACTIVE profile", () => {
  assert.throws(
    () => assertWritableEntityProfile({ id: "p1", status: "ACTIVE" }),
    (error) => error.code === "ENTITY_PROFILE_NOT_WRITABLE",
  );
});

test("assertDistinctAlignmentEnds rejects self edge", () => {
  assert.throws(
    () => assertDistinctAlignmentEnds("same", "same"),
    (error) => error.code === "GOAL_ALIGNMENT_SELF_REFERENCE",
  );
});

test("wouldCreateAlignmentCycle detects new cycle", () => {
  const edges = [
    { fromDefinitionId: "b", toDefinitionId: "c" },
    { fromDefinitionId: "c", toDefinitionId: "a" },
  ];

  assert.equal(wouldCreateAlignmentCycle(edges, "a", "b"), true);
  assert.equal(wouldCreateAlignmentCycle(edges, "a", "d"), false);
});

test("buildDefinitionSnapshot freezes definition fields", () => {
  const snapshot = buildDefinitionSnapshot({
    id: "d1",
    profileId: "p1",
    title: "هدف",
    description: null,
    measurementMethod: "KPI",
    targetValue: { toString: () => "10" },
    unit: "%",
    weight: { toString: () => "5" },
    priority: 1,
    source: "ADMIN",
    status: "ACTIVE",
  });

  assert.equal(snapshot.title, "هدف");
  assert.equal(snapshot.targetValue, "10");
  assert.equal(typeof snapshot.capturedAt, "string");
});