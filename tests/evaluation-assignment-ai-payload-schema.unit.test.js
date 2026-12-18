import assert from "node:assert/strict";
import { test } from "node:test";
import { postAssignmentAiMessageBodySchema } from "../src/modules/evaluations/evaluation.validation.js";

test("postAssignmentAiMessageBodySchema allows content and optional retry", () => {
  assert.equal(postAssignmentAiMessageBodySchema.additionalProperties, false);
  assert.deepEqual(postAssignmentAiMessageBodySchema.required, ["content"]);
  assert.equal(
    Object.keys(postAssignmentAiMessageBodySchema.properties ?? {}).length,
    2,
  );
  assert.ok(postAssignmentAiMessageBodySchema.properties.content);
  assert.ok(postAssignmentAiMessageBodySchema.properties.retryHumanMessageId);
});