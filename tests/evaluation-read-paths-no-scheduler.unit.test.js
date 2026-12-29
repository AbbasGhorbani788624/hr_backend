import assert from "node:assert/strict";
import { test } from "node:test";
import { getAssignmentById } from "../src/modules/evaluations/evaluation-assignment.service.js";
import { listParticipationAssignments } from "../src/modules/evaluations/evaluation-participation-list.service.js";
import { getParticipationWorkbench } from "../src/modules/evaluations/evaluation-participation-workbench.service.js";
import { getCycleAssignmentOverview } from "../src/modules/evaluations/evaluation-cycle-assignment-overview.service.js";
import { runEvaluationSchedulerTick } from "../src/modules/evaluations/evaluation-scheduler-tick.service.js";

const companyId = "co-1";
const userId = "user-1";
const employeeId = "emp-1";
const now = new Date("2026-06-20T12:00:00.000Z");

const overdueAssignment = {
  id: "asg-1",
  companyId,
  cycleId: "cyc-1",
  relationship: "TOP_DOWN",
  status: "ACTIVE",
  closeReason: null,
  closeReasonDetail: null,
  closedAt: null,
  evaluateeEmployeeId: employeeId,
  evaluatorEmployeeId: "emp-2",
  evaluatorExternalContactId: null,
  orgSnapshot: null,
  currentPhase: "FINAL",
  goalsSubmittedForAgreementAt: null,
  evaluateeGoalsApprovedAt: null,
  evaluatorGoalsApprovedAt: null,
  createdAt: now,
  updatedAt: now,
  evaluatee: {
    id: employeeId,
    employeeCode: "E1",
    person: { firstName: "A", lastName: "B" },
  },
  evaluatorEmployee: {
    id: "emp-2",
    employeeCode: "E2",
    person: { firstName: "C", lastName: "D" },
  },
  evaluatorExternal: null,
  phases: [
    {
      id: "p1",
      phase: "INITIAL",
      status: "CLOSED",
      opensAt: new Date("2026-06-01"),
      closesAt: new Date("2026-06-07"),
      closedAt: new Date("2026-06-07"),
    },
    {
      id: "p2",
      phase: "DURING",
      status: "CLOSED",
      opensAt: new Date("2026-06-07"),
      closesAt: new Date("2026-06-15"),
      closedAt: new Date("2026-06-15"),
    },
    {
      id: "p3",
      phase: "FINAL",
      status: "OPEN",
      opensAt: new Date("2026-06-15"),
      closesAt: new Date("2026-06-18T00:00:00.000Z"),
      closedAt: null,
    },
  ],
  cycle: {
    id: "cyc-1",
    companyId,
    cycleNumber: 1,
    name: "دوره",
    description: null,
    purpose: null,
    status: "ACTIVE",
    startDate: new Date("2026-06-01"),
    endDate: new Date("2026-06-30"),
    initialEndsAt: new Date("2026-06-07"),
    duringEndsAt: new Date("2026-06-15"),
    finalEndsAt: new Date("2026-06-29"),
    activatedAt: now,
    completedAt: null,
    cancelledAt: null,
    createdAt: now,
    updatedAt: now,
  },
};

const createReadPrisma = ({
  assignment = overdueAssignment,
  assignments = [overdueAssignment],
} = {}) => {
  const writes = { count: 0 };
  const denyWrite = async () => {
    writes.count += 1;
    throw new Error("scheduler write on GET");
  };

  const prisma = {
    user: {
      findUnique: async () => ({
        person: { employee: { id: employeeId, companyId } },
      }),
    },
    evaluationAssignment: {
      findMany: async () => assignments,
      findFirst: async () => assignment,
      update: denyWrite,
      updateMany: denyWrite,
    },
    evaluationAssignmentPhase: {
      findFirst: denyWrite,
      update: denyWrite,
      updateMany: denyWrite,
    },
    evaluationSelfAssessment: { findMany: async () => [] },
    evaluationCycle: {
      findFirst: async () => assignment?.cycle ?? null,
      findMany: async () => (assignment?.cycle ? [assignment.cycle] : []),
      update: denyWrite,
      updateMany: denyWrite,
    },
    evaluationGoal: {
      groupBy: async () => [],
      findMany: async () => [],
    },
    evaluationFormResponse: {
      findFirst: denyWrite,
      findMany: async () => [],
    },
    evaluationResult: { findMany: async () => [] },
    evaluationDevelopmentPlan: { findMany: async () => [] },
    notification: { create: denyWrite },
    $transaction: denyWrite,
  };

  return { prisma, writes };
};

test("GET participation list does not run the scheduler and still shows overdue from stored phases", async () => {
  const { prisma, writes } = createReadPrisma();
  const rows = await listParticipationAssignments(prisma, {
    companyId,
    userId,
    now,
  });
  assert.equal(writes.count, 0);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].phaseOverdue, true);
  assert.equal(rows[0].currentPhase, "FINAL");
});

test("GET participation workbench does not run the scheduler", async () => {
  const { prisma, writes } = createReadPrisma();
  const data = await getParticipationWorkbench(prisma, {
    companyId,
    userId,
    now,
  });
  assert.equal(writes.count, 0);
  assert.equal(data.assignments.length, 1);
  assert.equal(data.assignments[0].phaseOverdue, true);
});

test("GET assignment detail does not run the scheduler when no catch-up is needed", async () => {
  const { prisma, writes } = createReadPrisma();
  let catchUpInvoked = false;
  const data = await getAssignmentById(prisma, {
    companyId,
    assignmentId: overdueAssignment.id,
    now,
    runScheduleCatchUp: async () => {
      catchUpInvoked = true;
      return { status: "completed" };
    },
  });
  assert.equal(writes.count, 0);
  assert.equal(catchUpInvoked, false);
  assert.equal(data.id, overdueAssignment.id);
  assert.equal(data.currentPhase, "FINAL");
  assert.equal(data.phaseOverdue, true);
});

test("GET cycle assignment overview does not run the scheduler", async () => {
  const { prisma, writes } = createReadPrisma();
  const data = await getCycleAssignmentOverview(prisma, {
    companyId,
    cycleId: "cyc-1",
  });
  assert.equal(writes.count, 0);
  assert.equal(data.cycle.id, "cyc-1");
});

test("worker tick still invokes the scheduler for active companies", async () => {
  let processCalls = 0;
  const prisma = {
    company: {
      findMany: async () => [{ id: companyId }],
    },
  };
  await runEvaluationSchedulerTick(prisma, {
    log: () => {},
    logError: () => {},
    lockFn: async (_id, fn) => ({ status: "completed", result: await fn() }),
    processFn: async () => {
      processCalls += 1;
      return { ok: true };
    },
  });
  assert.equal(processCalls, 1);
});
