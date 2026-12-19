import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SHARED_ASSIGNMENT_AI_PURPOSE,
  getOrCreateSharedAssignmentAiConversation,
  resolveAssignmentParticipantContext,
  assertCanPostAssignmentAiMessage,
} from "../src/modules/evaluations/evaluation-assignment-ai-conversation.service.js";
import { assertEvaluationConversationAccess } from "../src/modules/evaluations/evaluation-self-assessment-conversation.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const assignmentId = "22222222-2222-4222-8222-222222222222";
const evaluateeUserId = "33333333-3333-4333-8333-333333333333";
const evaluatorUserId = "44444444-4444-4444-8444-444444444444";
const otherUserId = "55555555-5555-4555-8555-555555555555";
const evaluateeEmployeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const evaluatorEmployeeId = "ffffffff-ffff-4fff-8fff-ffffffffffff";

function createAssignment(overrides = {}) {
  return {
    id: assignmentId,
    companyId,
    status: "ACTIVE",
    currentPhase: "INITIAL",
    evaluateeEmployeeId,
    evaluatorEmployeeId,
    phases: [
      {
        phase: "INITIAL",
        status: "OPEN",
        closesAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ],
    ...overrides,
  };
}

function createMemoryPrisma() {
  const conversations = [];
  const messages = [];
  return {
    aiStudioConversation: {
      findFirst: async ({ where }) =>
        conversations.find((row) => {
          if (where.id && row.id !== where.id) return false;
          if (where.companyId && row.companyId !== where.companyId) return false;
          if (
            where.evaluationAssignmentId &&
            row.evaluationAssignmentId !== where.evaluationAssignmentId
          ) {
            return false;
          }
          if (where.purpose && row.purpose !== where.purpose) return false;
          return true;
        }) ?? null,
      create: async ({ data }) => {
        const duplicate = conversations.find(
          (row) =>
            row.companyId === data.companyId &&
            row.evaluationAssignmentId === data.evaluationAssignmentId &&
            row.purpose === data.purpose,
        );
        if (duplicate) {
          const error = new Error("Unique");
          error.code = "P2002";
          throw error;
        }
        conversations.push({ ...data, createdAt: new Date() });
        return { ...data, createdAt: new Date() };
      },
      update: async ({ where, data }) => {
        const row = conversations.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      },
    },
    evaluationAssignmentAiMessage: {
      create: async ({ data }) => {
        messages.push({ ...data, createdAt: new Date() });
        return messages[messages.length - 1];
      },
      findMany: async () => messages,
    },
    evaluationAssignment: {
      findFirst: async ({ where }) =>
        where.id === assignmentId && where.companyId === companyId
          ? createAssignment()
          : null,
    },
    user: {
      findUnique: async ({ where }) => {
        const map = {
          [evaluateeUserId]: {
            person: { employee: { id: evaluateeEmployeeId, companyId } },
          },
          [evaluatorUserId]: {
            person: { employee: { id: evaluatorEmployeeId, companyId } },
          },
          [otherUserId]: {
            person: { employee: { id: "99999999-9999-4999-8999-999999999999", companyId } },
          },
        };
        return map[where.id] ?? null;
      },
    },
    employee: {
      findFirst: async ({ where }) => {
        if (where.id === evaluateeEmployeeId) {
          return {
            id: evaluateeEmployeeId,
            person: { firstName: "ارزیابی", lastName: "شونده" },
          };
        }
        if (where.id === evaluatorEmployeeId) {
          return {
            id: evaluatorEmployeeId,
            person: { firstName: "ارزیاب", lastName: "اول" },
          };
        }
        return null;
      },
    },
    __conversations: conversations,
    __messages: messages,
  };
}

test("getOrCreateSharedAssignmentAiConversation is idempotent per assignment", async () => {
  const prisma = createMemoryPrisma();
  const first = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: evaluateeUserId,
  });
  const second = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: evaluatorUserId,
  });
  assert.equal(first.id, second.id);
  assert.equal(prisma.__conversations.length, 1);
  assert.equal(first.purpose, SHARED_ASSIGNMENT_AI_PURPOSE);
});

test("resolveAssignmentParticipantContext detects evaluatee and evaluator", async () => {
  const prisma = createMemoryPrisma();
  const assignment = createAssignment();
  const evaluatee = await resolveAssignmentParticipantContext(prisma, {
    companyId,
    assignment,
    userId: evaluateeUserId,
  });
  assert.equal(evaluatee.role, "EVALUATEE");
  const evaluator = await resolveAssignmentParticipantContext(prisma, {
    companyId,
    assignment,
    userId: evaluatorUserId,
  });
  assert.equal(evaluator.role, "EVALUATOR");
});

test("assertEvaluationConversationAccess allows evaluator on shared conversation", async () => {
  const prisma = createMemoryPrisma();
  const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: evaluateeUserId,
  });
  const allowed = await assertEvaluationConversationAccess(prisma, {
    userId: evaluatorUserId,
    conversationId: conversation.id,
  });
  assert.equal(allowed.id, conversation.id);
});

test("assertCanPostAssignmentAiMessage rejects closed initial phase", () => {
  const assignment = createAssignment({
    currentPhase: "INITIAL",
    phases: [{ phase: "INITIAL", status: "CLOSED", closesAt: new Date().toISOString() }],
  });
  assert.throws(
    () => assertCanPostAssignmentAiMessage(assignment),
    (error) => error.code === "INITIAL_PHASE_CLOSED",
  );
});

test("assertCanPostAssignmentAiMessage rejects closed final phase for TOP_DOWN", () => {
  const assignment = createAssignment({
    relationship: "TOP_DOWN",
    currentPhase: "FINAL",
    phases: [
      {
        phase: "INITIAL",
        status: "CLOSED",
        closesAt: new Date(Date.now() - 86_400_000).toISOString(),
      },
      {
        phase: "FINAL",
        status: "CLOSED",
        closesAt: new Date(Date.now() - 3_600_000).toISOString(),
      },
    ],
  });
  assert.throws(
    () => assertCanPostAssignmentAiMessage(assignment),
    (error) =>
      error.code === "FINAL_PHASE_CLOSED" &&
      String(error.message).includes("پایان دوره"),
  );
});

test("assertCanPostAssignmentAiMessage allows open during phase", () => {
  const assignment = createAssignment({
    currentPhase: "DURING",
    phases: [
      { phase: "INITIAL", status: "CLOSED", closesAt: new Date(Date.now() - 86_400_000).toISOString() },
      {
        phase: "DURING",
        status: "OPEN",
        closesAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ],
  });
  assert.doesNotThrow(() => assertCanPostAssignmentAiMessage(assignment));
});

test("resolveAssignmentParticipantContext rejects unrelated company employee", async () => {
  const prisma = createMemoryPrisma();
  const assignment = createAssignment();
  await assert.rejects(
    () =>
      resolveAssignmentParticipantContext(prisma, {
        companyId,
        assignment,
        userId: otherUserId,
      }),
    (error) => error.code === "FORBIDDEN",
  );
});