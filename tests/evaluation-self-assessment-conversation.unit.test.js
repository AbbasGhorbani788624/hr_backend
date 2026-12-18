import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getOrCreateEvaluateeSelfAssessmentConversation,
  assertEvaluationConversationAccess,
} from "../src/modules/evaluations/evaluation-self-assessment-conversation.service.js";

const assignmentId = "22222222-2222-4222-8222-222222222222";
const companyId = "11111111-1111-4111-8111-111111111111";
const userId = "33333333-3333-4333-8333-333333333333";
const evaluatorUserId = "44444444-4444-4444-8444-444444444444";
const evaluateeEmployeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const evaluatorEmployeeId = "ffffffff-ffff-4fff-8fff-ffffffffffff";

function createMemoryPrisma() {
  const conversations = [];
  return {
    aiStudioConversation: {
      findFirst: async ({ where }) =>
        conversations.find(
          (row) =>
            (!where.id || row.id === where.id) &&
            (!where.userId || row.userId === where.userId) &&
            (!where.companyId || row.companyId === where.companyId) &&
            (!where.evaluationAssignmentId ||
              row.evaluationAssignmentId === where.evaluationAssignmentId) &&
            (!where.purpose || row.purpose === where.purpose),
        ) ?? null,
      create: async ({ data }) => {
        const duplicate = conversations.find(
          (row) =>
            row.companyId === data.companyId &&
            row.evaluationAssignmentId === data.evaluationAssignmentId &&
            row.purpose === data.purpose,
        );
        if (duplicate) {
          const error = new Error("Unique constraint");
          error.code = "P2002";
          throw error;
        }
        conversations.push({ ...data });
        return { ...data };
      },
    },
    __store: conversations,
  };
}

test("getOrCreateEvaluateeSelfAssessmentConversation returns same id on repeat", async () => {
  const prisma = createMemoryPrisma();
  const first = await getOrCreateEvaluateeSelfAssessmentConversation(prisma, {
    userId,
    companyId,
    assignmentId,
  });
  const second = await getOrCreateEvaluateeSelfAssessmentConversation(prisma, {
    userId,
    companyId,
    assignmentId,
  });
  assert.equal(first.id, second.id);
  assert.equal(prisma.__store.length, 1);
});

test("assertEvaluationConversationAccess rejects unrelated user on shared assignment conversation", async () => {
  const conversationId = "conv-1";
  const prisma = {
    aiStudioConversation: {
      findFirst: async () => ({
        id: conversationId,
        userId: "other-user",
        companyId,
        evaluationAssignmentId: assignmentId,
        purpose: "EVALUATION_ASSIGNMENT_SHARED_AI",
      }),
    },
    evaluationAssignment: {
      findFirst: async () => ({
        id: assignmentId,
        companyId,
        evaluateeEmployeeId,
        evaluatorEmployeeId,
      }),
    },
    user: {
      findUnique: async () => ({
        person: {
          employee: {
            id: "99999999-9999-4999-8999-999999999999",
            companyId,
          },
        },
      }),
    },
  };
  await assert.rejects(
    () =>
      assertEvaluationConversationAccess(prisma, {
        userId,
        conversationId,
      }),
    (error) => error.code === "FORBIDDEN",
  );
});

test("assertEvaluationConversationAccess allows assignment evaluator", async () => {
  const conversationId = "conv-1";
  const prisma = {
    aiStudioConversation: {
      findFirst: async () => ({
        id: conversationId,
        userId,
        companyId,
        evaluationAssignmentId: assignmentId,
        purpose: "EVALUATION_ASSIGNMENT_SHARED_AI",
      }),
    },
    evaluationAssignment: {
      findFirst: async () => ({
        id: assignmentId,
        companyId,
        evaluateeEmployeeId,
        evaluatorEmployeeId,
      }),
    },
    user: {
      findUnique: async ({ where }) =>
        where.id === evaluatorUserId
          ? {
              person: {
                employee: { id: evaluatorEmployeeId, companyId },
              },
            }
          : null,
    },
  };
  const conversation = await assertEvaluationConversationAccess(prisma, {
    userId: evaluatorUserId,
    conversationId,
  });
  assert.equal(conversation.id, conversationId);
});