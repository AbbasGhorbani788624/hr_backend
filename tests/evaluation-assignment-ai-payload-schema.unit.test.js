import assert from "node:assert/strict";
import { test } from "node:test";
import { postAssignmentAiMessageBodySchema } from "../src/modules/evaluations/evaluation.validation.js";

test("postAssignmentAiMessageBodySchema allows content and optional retry", () => {
  assert.equal(postAssignmentAiMessageBodySchema.additionalProperties, false);
  assert.deepEqual(postAssignmentAiMessageBodySchema.required, ["content"]);
  const propertyKeys = Object.keys(
    postAssignmentAiMessageBodySchema.properties ?? {},
  );
  assert.equal(propertyKeys.length, 4);
  assert.ok(postAssignmentAiMessageBodySchema.properties.content);
  assert.ok(postAssignmentAiMessageBodySchema.properties.retryHumanMessageId);
  assert.ok(postAssignmentAiMessageBodySchema.properties.replyToAiMessageId);
  assert.ok(postAssignmentAiMessageBodySchema.properties.goalChatContext);
});