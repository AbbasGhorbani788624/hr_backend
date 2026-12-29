import assert from "node:assert/strict";
import test from "node:test";
import {
  canEvaluatorViewSubmittedSelfAssessment,
  mapSelfAssessmentForApi,
  resolveSelfAssessmentDisplayStatus,
  SELF_ASSESSMENT_DISPLAY_STATUS,
} from "../src/modules/evaluations/evaluation-self-assessment-display.js";

test("resolveSelfAssessmentDisplayStatus maps row states", () => {
  assert.equal(resolveSelfAssessmentDisplayStatus(null), "NOT_STARTED");
  assert.equal(
    resolveSelfAssessmentDisplayStatus({ status: "DRAFT" }),
    SELF_ASSESSMENT_DISPLAY_STATUS.DRAFT,
  );
  assert.equal(
    resolveSelfAssessmentDisplayStatus({ status: "SUBMITTED" }),
    SELF_ASSESSMENT_DISPLAY_STATUS.SUBMITTED,
  );
  assert.equal(
    resolveSelfAssessmentDisplayStatus({ status: "ANALYZED" }),
    SELF_ASSESSMENT_DISPLAY_STATUS.ANALYZED,
  );
});

test("evaluator cannot view draft; can view submitted snapshot", () => {
  assert.equal(
    canEvaluatorViewSubmittedSelfAssessment({ status: "DRAFT" }),
    false,
  );
  assert.equal(
    canEvaluatorViewSubmittedSelfAssessment({ status: "SUBMITTED" }),
    true,
  );
  const mapped = mapSelfAssessmentForApi(
    {
      id: "sa-1",
      assignmentId: "a-1",
      status: "SUBMITTED",
      responses: { q1: "draft" },
      submittedResponsesSnapshot: { q1: "final" },
      submittedAt: new Date("2026-01-01"),
      formSnapshotId: "fs-1",
      aiRunId: null,
      conversationId: null,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
      formSnapshot: { schema: { title: "فرم", questions: [] } },
      aiRun: null,
      analysisOutput: null,
      analysisError: null,
    },
    { role: "evaluator" },
  );
  assert.equal(mapped.responses.q1, "final");
  assert.equal(mapped.analysis, null);
  assert.equal(mapped.conversationId, null);
  assert.equal(mapped.aiRun, undefined);
  assert.equal(mapped.aiRunId, undefined);
});

test("evaluatee receives analysis payload", () => {
  const mapped = mapSelfAssessmentForApi(
    {
      id: "sa-1",
      assignmentId: "a-1",
      status: "ANALYZED",
      responses: {},
      submittedResponsesSnapshot: { q1: "x" },
      submittedAt: new Date("2026-01-01"),
      formSnapshotId: "fs-1",
      aiRunId: null,
      conversationId: "c-1",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
      formSnapshot: { schema: { questions: [] } },
      aiRun: null,
      analysisOutput: { summary: "جمع‌بندی" },
      analysisError: null,
    },
    { role: "evaluatee" },
  );
  assert.equal(mapped.displayStatus, "ANALYZED");
  assert.equal(mapped.analysis?.summary, "جمع‌بندی");
});