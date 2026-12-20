import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isInitialGoalsAgreementMet,
  processInitialPhaseExpirations,
} from "../src/modules/evaluations/evaluation-initial-expiry.service.js";
import { processDuringPhaseExpirations } from "../src/modules/evaluations/evaluation-during-expiry.service.js";
import { processFinalPhaseExpirations } from "../src/modules/evaluations/evaluation-final-expiry.service.js";

const companyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const cycleId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const assignmentRow = (overrides = {}) => ({
  id: assignmentId,
  companyId,
  cycleId,
  status: "ACTIVE",
  currentPhase: "INITIAL",
  evaluateeGoalsApprovedAt: new Date("2026-01-01"),
  evaluatorGoalsApprovedAt: new Date("2026-01-02"),
  cycle: { id: cycleId, name: "دوره ۱", initialEndsAt: new Date("2026-01-01") },
  ...overrides,
});

const attachGoalCounts = (prisma, { unlocked = 0, locked = 1 } = {}) => {
  prisma.evaluationGoal = {
    count: async ({ where }) => {
      if (where.status?.not === "LOCKED") {
        return unlocked;
      }
      if (where.status === "LOCKED") {
        return locked;
      }
      return 0;
    },
  };
  return prisma;
};

const basePrisma = (overrides = {}) => {
  const prisma = {
    evaluationAssignmentPhase: {
      updateMany: async () => ({ count: 1 }),
    },
    evaluationCycle: {
      updateMany: async () => ({ count: 0 }),
    },
    userCompanyRole: {
      findMany: async () => [{ userId: "admin-user" }],
    },
    notification: {
      create: async ({ data }) => data,
    },
    employee: {
      findMany: async () => [],
    },
    $transaction: async (fn) => fn(prisma),
    ...overrides,
  };
  return prisma;
};

test("isInitialGoalsAgreementMet is true when goals locked and both approved (no self-assessment)", async () => {
  const prisma = attachGoalCounts(basePrisma(), { locked: 2 });
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow(),
  });
  assert.equal(met, true);
});

test("isInitialGoalsAgreementMet is false without bilateral approval", async () => {
  const prisma = attachGoalCounts(basePrisma());
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow({ evaluatorGoalsApprovedAt: null }),
  });
  assert.equal(met, false);
});

test("goals agreed without self-assessment does not imply assignment should close (agreement met)", async () => {
  const prisma = attachGoalCounts(basePrisma(), { locked: 1 });
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow(),
  });
  assert.equal(met, true);
});

test("initial expiry: goals agreed, no self-assessment → advance to DURING", async () => {
  const updates = [];
  const prisma = attachGoalCounts(
    basePrisma({
      evaluationAssignment: {
        findMany: async () => [assignmentRow()],
        findFirst: async () => assignmentRow(),
        update: async ({ data }) => {
          updates.push(data);
          return assignmentRow({ ...data });
        },
      },
    }),
    { locked: 1 },
  );

  const result = await processInitialPhaseExpirations(prisma, {
    companyId,
    now: new Date("2026-02-01"),
  });

  assert.equal(result.advancedCount, 1);
  assert.deepEqual(result.advancedAssignmentIds, [assignmentId]);
  assert.equal(result.processedCount, 0);
  assert.ok(updates.some((u) => u.currentPhase === "DURING"));
  assert.ok(!updates.some((u) => u.status === "CLOSED"));
});

test("initial expiry: goals agreed with self-assessment submitted → still advance to DURING", async () => {
  const updates = [];
  const prisma = attachGoalCounts(
    basePrisma({
      evaluationAssignment: {
        findMany: async () => [assignmentRow()],
        findFirst: async () => assignmentRow(),
        update: async ({ data }) => {
          updates.push(data);
          return {};
        },
      },
      evaluationSelfAssessment: {
        findFirst: async () => ({ id: "sa-1", status: "SUBMITTED" }),
      },
    }),
    { locked: 3 },
  );

  const result = await processInitialPhaseExpirations(prisma, {
    companyId,
    now: new Date("2026-02-01"),
  });

  assert.equal(result.advancedCount, 1);
  assert.equal(result.processedCount, 0);
  assert.ok(updates.some((u) => u.currentPhase === "DURING"));
});

test("initial expiry: goals not agreed → close assignment and notify admin", async () => {
  const closedPayloads = [];
  const notifications = [];
  const prisma = attachGoalCounts(
    basePrisma({
      evaluationAssignment: {
        findMany: async () => [
          assignmentRow({
            evaluateeGoalsApprovedAt: null,
            evaluatorGoalsApprovedAt: null,
          }),
        ],
        findFirst: async () =>
          assignmentRow({
            evaluateeGoalsApprovedAt: null,
            evaluatorGoalsApprovedAt: null,
          }),
        update: async ({ data }) => {
          closedPayloads.push(data);
          return {};
        },
      },
      notification: {
        create: async ({ data }) => {
          notifications.push(data);
          return data;
        },
      },
    }),
    { locked: 0, unlocked: 2 },
  );

  const result = await processInitialPhaseExpirations(prisma, {
    companyId,
    now: new Date("2026-02-01"),
  });

  assert.equal(result.processedCount, 1);
  assert.equal(result.advancedCount, 0);
  assert.equal(result.assignmentIds[0], assignmentId);
  assert.equal(closedPayloads[0]?.status, "CLOSED");
  assert.equal(closedPayloads[0]?.closeReason, "INITIAL_GOAL_AGREEMENT_EXPIRED");
  assert.ok(
    !String(closedPayloads[0]?.closeReasonDetail ?? "").includes("خودارزیابی"),
  );
  assert.ok(notifications.length >= 1);
});

test("during expiry: advances to FINAL without closing assignment", async () => {
  const updates = [];
  const prisma = basePrisma({
    evaluationAssignment: {
      findMany: async () => [{ id: assignmentId, companyId }],
      findFirst: async () => ({
        id: assignmentId,
        companyId,
        status: "ACTIVE",
        currentPhase: "DURING",
      }),
      update: async ({ data }) => {
        updates.push(data);
        return {};
      },
    },
  });

  const result = await processDuringPhaseExpirations(prisma, {
    companyId,
    now: new Date("2026-06-01"),
    userId: null,
  });

  assert.equal(result.processedCount, 1);
  assert.ok(updates.some((u) => u.currentPhase === "FINAL"));
  assert.ok(!updates.some((u) => u.status === "CLOSED"));
});

test("final expiry: no submitted form → close assignment and notify admin", async () => {
  const closedPayloads = [];
  const notifications = [];
  const prisma = basePrisma({
    evaluationAssignment: {
      findMany: async () => [
        {
          id: assignmentId,
          companyId,
          cycleId,
          status: "ACTIVE",
          currentPhase: "FINAL",
          cycle: { id: cycleId, name: "دوره ۱", finalEndsAt: new Date("2026-01-01") },
        },
      ],
      findFirst: async () => ({
        id: assignmentId,
        companyId,
        status: "ACTIVE",
        currentPhase: "FINAL",
      }),
      update: async ({ data }) => {
        closedPayloads.push(data);
        return {};
      },
    },
    evaluationFormResponse: {
      findFirst: async () => null,
    },
    notification: {
      create: async ({ data }) => {
        notifications.push(data);
        return data;
      },
    },
  });

  const result = await processFinalPhaseExpirations(prisma, {
    companyId,
    now: new Date("2026-02-01"),
  });

  assert.equal(result.processedCount, 1);
  assert.equal(closedPayloads[0]?.status, "CLOSED");
  assert.equal(closedPayloads[0]?.closeReason, "PHASE_TASKS_INCOMPLETE");
  assert.ok(notifications.length >= 1);
});