import assert from "node:assert/strict";
import { test } from "node:test";
import { sortParticipationAssignmentsNewestFirst } from "../src/modules/evaluations/evaluation-participation-cartable-sort.js";

test("sortParticipationAssignmentsNewestFirst orders by updatedAt descending", () => {
  const sorted = sortParticipationAssignmentsNewestFirst([
    { id: "a", updatedAt: "2026-01-01T00:00:00.000Z" },
    { id: "b", updatedAt: "2026-06-01T00:00:00.000Z" },
    { id: "c", updatedAt: "2026-03-01T00:00:00.000Z" },
  ]);
  assert.deepEqual(
    sorted.map((row) => row.id),
    ["b", "c", "a"],
  );
});