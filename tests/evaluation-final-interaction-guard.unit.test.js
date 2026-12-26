import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FINAL_EVALUATION_PUBLISHED_LOCKED_CODE,
  assertFinalPhaseAiMessagingAllowed,
} from "../src/modules/evaluations/evaluation-final-interaction-guard.service.js";

const baseAssignment = {
  currentPhase: "FINAL",
  relationship: "PEER",
  evaluatorEmployeeId: "ev-1",
  evaluatorExternalContactId: null,
  status: "ACTIVE",
};

test("evaluatee cannot post in FINAL unified chat", async () => {
  const prisma = {
    evaluationResult: { findFirst: async () => null },
  };
  await assert.rejects(
    () =>
      assertFinalPhaseAiMessagingAllowed(prisma, {
        companyId: "c1",
        assignmentId: "a1",
        assignment: baseAssignment,
        participant: { role: "EVALUATEE" },
      }),
    (error) => error.code === "FINAL_EVALUATEE_READ_ONLY",
  );
});

test("evaluator blocked after result published", async () => {
  const prisma = {
    evaluationResult: {
      findFirst: async () => ({ status: "PUBLISHED" }),
    },
  };
  await assert.rejects(
    () =>
      assertFinalPhaseAiMessagingAllowed(prisma, {
        companyId: "c1",
        assignmentId: "a1",
        assignment: baseAssignment,
        participant: { role: "EVALUATOR" },
      }),
    (error) => error.code === FINAL_EVALUATION_PUBLISHED_LOCKED_CODE,
  );
});

test("evaluator may post when result not published", async () => {
  const prisma = {
    evaluationResult: { findFirst: async () => ({ status: "DRAFT" }) },
  };
  await assertFinalPhaseAiMessagingAllowed(prisma, {
    companyId: "c1",
    assignmentId: "a1",
    assignment: baseAssignment,
    participant: { role: "EVALUATOR" },
  });
});