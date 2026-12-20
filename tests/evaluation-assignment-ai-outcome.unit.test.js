import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSIGNMENT_AI_ERROR_CATEGORIES,
  ASSIGNMENT_AI_OUTCOMES,
  buildAssignmentAiMessageApiResponse,
  classifyAssignmentAiErrorCategory,
} from "../src/modules/evaluations/evaluation-assignment-ai-outcome.service.js";

test("buildAssignmentAiMessageApiResponse sets FORM_CREATED fields", () => {
  const dto = buildAssignmentAiMessageApiResponse({
    humanMessage: { id: "h1" },
    outcome: ASSIGNMENT_AI_OUTCOMES.FORM_CREATED,
    errorCategory: ASSIGNMENT_AI_ERROR_CATEGORIES.NONE,
  });
  assert.equal(dto.outcome, "FORM_CREATED");
  assert.equal(dto.providerError, false);
  assert.equal(dto.errorCategory, "NONE");
  assert.equal(dto.humanMessageId, "h1");
});

test("buildAssignmentAiMessageApiResponse infers AI_FAILED when providerError", () => {
  const dto = buildAssignmentAiMessageApiResponse({
    humanMessage: { id: "h2" },
    providerError: true,
    errorCode: "SELF_ASSESSMENT_AI_EMPTY",
    aiRunId: "run-1",
  });
  assert.equal(dto.outcome, "AI_FAILED");
  assert.equal(dto.errorCategory, "AI_PROVIDER");
  assert.equal(dto.errorCode, "SELF_ASSESSMENT_AI_EMPTY");
});

test("classifyAssignmentAiErrorCategory maps AI codes", () => {
  assert.equal(
    classifyAssignmentAiErrorCategory({ code: "SELF_ASSESSMENT_AI_EMPTY" }),
    "AI_PROVIDER",
  );
  assert.equal(
    classifyAssignmentAiErrorCategory({ code: "FORBIDDEN", statusCode: 403 }),
    "USER",
  );
});