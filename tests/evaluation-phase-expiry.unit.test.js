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
  companyAdminGoalsApprovedAt: new Date("2026-01-02"),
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

const attachSelfAssessment = (prisma, status = "SUBMITTED") => {
  prisma.evaluationSelfAssessment = {
    findFirst: async () => (status ? { status } : null),
  };
  return prisma;
};

const basePrisma = (overrides = {}) => {
  const prisma = {
    evaluationAssignment: {
      count: async () => 0,
    },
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
      deleteMany: async () => ({ count: 0 }),
    },
    employee: {
      findMany: async () => [],
    },
    $transaction: async (fn) => fn(prisma),
    ...overrides,
  };
  return prisma;
};

test("isInitialGoalsAgreementMet is true when goals locked, tri-party approved, self-assessment submitted", async () => {
  const prisma = attachSelfAssessment(
    attachGoalCounts(basePrisma(), { locked: 2 }),
    "SUBMITTED",
  );
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow(),
  });
  assert.equal(met, true);
});

test("isInitialGoalsAgreementMet is false when goals agreed but self-assessment missing", async () => {
  const prisma = attachSelfAssessment(
    attachGoalCounts(basePrisma(), { locked: 2 }),
    null,
  );
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow(),
  });
  assert.equal(met, false);
});

test("isInitialGoalsAgreementMet is false without tri-party approval", async () => {
  const prisma = attachGoalCounts(basePrisma());
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow({ companyAdminGoalsApprovedAt: null }),
  });
  assert.equal(met, false);
});

test("isInitialGoalsAgreementMet is false when only evaluator approved", async () => {
  const prisma = attachGoalCounts(basePrisma(), { locked: 2 });
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow({
      evaluatorGoalsApprovedAt: new Date("2026-01-02"),
      companyAdminGoalsApprovedAt: null,
      evaluateeGoalsApprovedAt: null,
    }),
  });
  assert.equal(met, false);
});

test("isInitialGoalsAgreementMet is false when only company admin approved", async () => {
  const prisma = attachGoalCounts(basePrisma(), { locked: 2 });
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow({
      evaluatorGoalsApprovedAt: null,
      companyAdminGoalsApprovedAt: new Date("2026-01-02"),
      evaluateeGoalsApprovedAt: null,
    }),
  });
  assert.equal(met, false);
});

test("isInitialGoalsAgreementMet is false when evaluator and admin approved but evaluatee has not", async () => {
  const prisma = attachGoalCounts(basePrisma(), { locked: 0, unlocked: 2 });
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow({
      evaluatorGoalsApprovedAt: new Date("2026-01-02"),
      companyAdminGoalsApprovedAt: new Date("2026-01-02"),
      evaluateeGoalsApprovedAt: null,
    }),
  });
  assert.equal(met, false);
});

test("isInitialGoalsAgreementMet is false when tri-party approved but goals not fully locked", async () => {
  const prisma = attachGoalCounts(basePrisma(), { locked: 1, unlocked: 1 });
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow(),
  });
  assert.equal(met, false);
});

test("initial expiry: idempotent second tick does not close or notify again", async () => {
  const notifications = [];
  let assignmentStatus = "ACTIVE";
  const row = () =>
    assignmentRow({
      evaluateeGoalsApprovedAt: null,
      evaluatorGoalsApprovedAt: null,
      companyAdminGoalsApprovedAt: null,
    });

  const prisma = attachSelfAssessment(
    attachGoalCounts(
      basePrisma({
        evaluationAssignment: {
          count: async () => 0,
          findMany: async () =>
            assignmentStatus === "ACTIVE" ? [row()] : [],
          findFirst: async () =>
            assignmentStatus === "ACTIVE" ? row() : null,
          update: async ({ data }) => {
            if (data.status === "CLOSED") {
              assignmentStatus = "CLOSED";
            }
            return {};
          },
        },
        notification: {
          create: async ({ data }) => {
            notifications.push(data);
            return data;
          },
          deleteMany: async () => ({ count: 0 }),
        },
      }),
      { locked: 0, unlocked: 1 },
    ),
    null,
  );

  const first = await processInitialPhaseExpirations(prisma, {
    companyId,
    now: new Date("2026-02-01"),
  });
  assert.equal(first.processedCount, 1);
  assert.equal(assignmentStatus, "CLOSED");
  const notificationCountAfterFirst = notifications.length;
  assert.ok(notificationCountAfterFirst >= 1);

  const second = await processInitialPhaseExpirations(prisma, {
    companyId,
    now: new Date("2026-02-01"),
  });
  assert.equal(second.processedCount, 0);
  assert.equal(second.advancedCount, 0);
  assert.equal(notifications.length, notificationCountAfterFirst);
});

test("goals agreed without self-assessment does not satisfy initial gate", async () => {
  const prisma = attachSelfAssessment(
    attachGoalCounts(basePrisma(), { locked: 1 }),
    null,
  );
  const met = await isInitialGoalsAgreementMet(prisma, {
    companyId,
    assignmentId,
    assignment: assignmentRow(),
  });
  assert.equal(met, false);
});

test("initial expiry: goals agreed with self-assessment submitted → advance to DURING", async () => {
  const updates = [];
  const prisma = attachSelfAssessment(
    attachGoalCounts(
      basePrisma({
        evaluationAssignment: {
          count: async () => 0,
          findMany: async () => [assignmentRow()],
          findFirst: async () => assignmentRow(),
          update: async ({ data }) => {
            updates.push(data);
            return assignmentRow({ ...data });
          },
        },
      }),
      { locked: 2 },
    ),
    "SUBMITTED",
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
        count: async () => 0,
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
  const prisma = attachSelfAssessment(
    attachGoalCounts(
      basePrisma({
        evaluationAssignment: {
          count: async () => 0,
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
          deleteMany: async () => ({ count: 0 }),
        },
      }),
      { locked: 0, unlocked: 2 },
    ),
    null,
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