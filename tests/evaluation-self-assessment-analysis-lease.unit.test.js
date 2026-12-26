import assert from "node:assert/strict";
import test from "node:test";
import {
  SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS_CODE,
  runSelfAssessmentAnalysis,
} from "../src/modules/evaluations/evaluation-self-assessment-analysis.service.js";

/**
 * Integration-style lease tests require PostgreSQL FOR UPDATE.
 * This documents expected inProgressPolicy behaviour for QA.
 */
test("SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS_CODE is stable for API clients", () => {
  assert.equal(
    SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS_CODE,
    "SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS",
  );
});

test("runSelfAssessmentAnalysis rejects missing row", async () => {
  const prisma = {
    $transaction: async (fn) => fn(prisma),
    $executeRaw: async () => undefined,
    evaluationSelfAssessment: {
      findFirst: async () => null,
    },
  };

  await assert.rejects(
    () =>
      runSelfAssessmentAnalysis(prisma, {
        companyId: "c1",
        assignmentId: "a1",
        selfAssessmentId: "sa1",
        userId: "u1",
        inProgressPolicy: "throw",
      }),
    (error) => error?.code === "SELF_ASSESSMENT_NOT_FOUND",
  );
});