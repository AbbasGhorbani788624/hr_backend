import assert from "node:assert/strict";
import { test } from "node:test";
import {
  submitSelfAssessment,
  updateSelfAssessmentResponses,
  startSelfAssessmentSession,
} from "../src/modules/evaluations/evaluation-self-assessment.service.js";

const companyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "uuuuuuuu-uuuu-4uuu-8uuu-uuuuuuuuuuuu";

const closesAt = new Date("2026-06-01T12:00:00.000Z");
const beforeDeadline = new Date("2026-06-01T11:59:00.000Z");
const afterDeadline = new Date("2026-06-01T12:00:01.000Z");

const initialAssignment = () => ({
  id: assignmentId,
  companyId,
  status: "ACTIVE",
  currentPhase: "INITIAL",
  evaluateeEmployeeId: "emp-evaluatee",
  phases: [
    {
      phase: "INITIAL",
      status: "OPEN",
      opensAt: new Date("2026-01-01"),
      closesAt,
    },
  ],
  cycle: { status: "ACTIVE" },
});

const assertRejectsInitialClosed = async (fn) => {
  try {
    await fn();
    assert.fail("expected INITIAL_PHASE_CLOSED");
  } catch (error) {
    assert.equal(error.code, "INITIAL_PHASE_CLOSED");
  }
};

const baseAuthPrisma = (assignment) => ({
  evaluationAssignment: {
    findFirst: async () => assignment,
  },
  user: {
    findUnique: async () => ({
      person: { employee: { id: "emp-evaluatee", companyId } },
    }),
  },
});

test("submitSelfAssessment succeeds before INITIAL closesAt", async () => {
  let submitted = false;
  const schema = {
    questions: [
      {
        id: "q1",
        questionType: "TEXT",
        prompt: "x",
        required: true,
        config: {},
      },
    ],
  };
  const prisma = {
    ...baseAuthPrisma(initialAssignment()),
    evaluationSelfAssessment: {
      findFirst: async () => ({
        id: "sa1",
        assignmentId,
        status: "DRAFT",
        responses: { q1: "ok" },
        formSnapshot: {
          kind: "SELF_ASSESSMENT",
          assignmentId,
          formSource: "GOAL_DERIVED",
          schema,
        },
      }),
      update: async ({ data }) => {
        submitted = data.status === "SUBMITTED";
        return {
          id: "sa1",
          assignmentId,
          status: data.status,
          responses: data.responses,
          submittedAt: data.submittedAt,
          formSnapshot: {
          kind: "SELF_ASSESSMENT",
          assignmentId,
          formSource: "GOAL_DERIVED",
          schema,
        },
          aiRun: null,
        };
      },
    },
    $transaction: async (fn) => fn(prisma),
  };
  prisma.auditLog = { create: async () => ({}) };

  await submitSelfAssessment(prisma, {
    companyId,
    assignmentId,
    userId,
    now: beforeDeadline,
    scheduleAnalysis: false,
  });
  assert.equal(submitted, true);
});

test("submitSelfAssessment rejects exactly at closesAt", async () => {
  const prisma = {
    ...baseAuthPrisma(initialAssignment()),
    evaluationSelfAssessment: { findFirst: async () => null },
  };
  await assertRejectsInitialClosed(() =>
    submitSelfAssessment(prisma, {
      companyId,
      assignmentId,
      userId,
      now: closesAt,
    }),
  );
});

test("submitSelfAssessment rejects after closesAt while currentPhase still INITIAL", async () => {
  const prisma = {
    ...baseAuthPrisma(initialAssignment()),
    evaluationSelfAssessment: { findFirst: async () => null },
  };
  await assertRejectsInitialClosed(() =>
    submitSelfAssessment(prisma, {
      companyId,
      assignmentId,
      userId,
      now: afterDeadline,
    }),
  );
});

test("updateSelfAssessmentResponses rejects after closesAt", async () => {
  const prisma = baseAuthPrisma(initialAssignment());
  await assertRejectsInitialClosed(() =>
    updateSelfAssessmentResponses(prisma, {
      companyId,
      assignmentId,
      userId,
      responses: { q1: "x" },
      now: afterDeadline,
    }),
  );
});

test("startSelfAssessmentSession rejects after closesAt", async () => {
  const prisma = {
    ...baseAuthPrisma(initialAssignment()),
    evaluationSelfAssessment: { findFirst: async () => null },
  };
  await assertRejectsInitialClosed(() =>
    startSelfAssessmentSession(prisma, {
      companyId,
      assignmentId,
      userId,
      now: afterDeadline,
    }),
  );
});

test("reject after deadline does not mutate self-assessment row", async () => {
  let updates = 0;
  const prisma = {
    ...baseAuthPrisma(initialAssignment()),
    evaluationSelfAssessment: {
      findFirst: async () => ({
        id: "sa1",
        status: "DRAFT",
        formSnapshot: {
          kind: "SELF_ASSESSMENT",
          assignmentId,
          schema: {
            assignmentId,
            questions: [
              { id: "q1", questionType: "TEXT", required: true, config: {} },
            ],
          },
        },
      }),
      update: async () => {
        updates += 1;
        return {};
      },
    },
  };
  await assertRejectsInitialClosed(() =>
    updateSelfAssessmentResponses(prisma, {
      companyId,
      assignmentId,
      userId,
      responses: { q1: "x" },
      now: afterDeadline,
    }),
  );
  assert.equal(updates, 0);
});