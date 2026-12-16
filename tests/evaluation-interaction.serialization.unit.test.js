import assert from "node:assert/strict";
import { test } from "node:test";
import { mapInteractionForViewer } from "../src/modules/evaluations/evaluation-interaction.serialization.js";

const row = {
  id: "i1",
  assignmentId: "a1",
  participantRole: "EVALUATOR",
  authorEmployeeId: "e1",
  rawContent: "raw secret",
  processedContent: "formal self",
  publishedContent: "formal public",
  createdAt: new Date().toISOString(),
};

test("counterpart sees only published message", () => {
  const view = mapInteractionForViewer(row, "EVALUATEE");
  assert.equal(view.counterpartMessage, "formal public");
  assert.equal(view.rawContent, undefined);
  assert.equal(view.mine, false);
});

test("author sees raw and processed", () => {
  const view = mapInteractionForViewer(row, "EVALUATOR");
  assert.equal(view.rawContent, "raw secret");
  assert.equal(view.processedContent, "formal self");
  assert.equal(view.mine, true);
});