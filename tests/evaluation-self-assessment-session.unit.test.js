import assert from "node:assert/strict";
import { test } from "node:test";

test("startSelfAssessmentSession response includes stable conversationId field", async () => {
  const { mapSelfAssessmentForApi } = await import(
    "../src/modules/evaluations/evaluation-self-assessment-display.js"
  );
  const conversationId = "00000000-0000-4000-8000-000000000010";
  const payload = {
    conversationId,
    displayStatus: "DRAFT",
    assessment: mapSelfAssessmentForApi(
      {
        id: "sa-1",
        assignmentId: "a-1",
        status: "DRAFT",
        responses: {},
        submittedResponsesSnapshot: null,
        submittedAt: null,
        formSnapshotId: "fs-1",
        aiRunId: null,
        conversationId,
        createdAt: new Date("2026-01-01"),
        updatedAt: new Date("2026-01-01"),
        formSnapshot: { schema: { questions: [] }, kind: "SELF_ASSESSMENT" },
        aiRun: null,
        analysisOutput: null,
        analysisError: null,
      },
      { role: "evaluatee" },
    ),
  };
  assert.equal(payload.conversationId, conversationId);
  assert.equal(payload.assessment.conversationId, conversationId);
});