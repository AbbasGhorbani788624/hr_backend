import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assignmentMayNeedScheduleCatchUp,
  runEvaluationScheduleCatchUpForCompany,
} from "../src/modules/evaluations/evaluation-scheduler-catchup.service.js";
import { processDuringPhaseExpirations } from "../src/modules/evaluations/evaluation-during-expiry.service.js";
import { runEvaluationSchedulerTick } from "../src/modules/evaluations/evaluation-scheduler-tick.service.js";
import { getAssignmentById } from "../src/modules/evaluations/evaluation-assignment.service.js";

const companyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const activeDuringAssignment = (duringEndsAt, now) => ({
  status: "ACTIVE",
  currentPhase: "DURING",
  cycle: {
    status: "ACTIVE",
    initialEndsAt: new Date("2026-01-01"),
    duringEndsAt,
    finalEndsAt: new Date("2026-12-31"),
  },
  phases: [
    { phase: "DURING", status: "OPEN", opensAt: new Date("2026-01-01"), closesAt: duringEndsAt },
    { phase: "FINAL", status: "UPCOMING", opensAt: duringEndsAt, closesAt: new Date("2026-12-31") },
  ],
});

test("assignmentMayNeedScheduleCatchUp is true when duringEndsAt passed and still on DURING", () => {
  const duringEndsAt = new Date("2026-06-01T12:15:00.000Z");
  const now = new Date("2026-06-01T12:15:30.000Z");
  assert.equal(
    assignmentMayNeedScheduleCatchUp(activeDuringAssignment(duringEndsAt, now), now),
    true,
  );
});

test("assignmentMayNeedScheduleCatchUp is false when during deadline not reached", () => {
  const duringEndsAt = new Date("2026-06-01T12:15:00.000Z");
  const now = new Date("2026-06-01T12:14:00.000Z");
  assert.equal(
    assignmentMayNeedScheduleCatchUp(activeDuringAssignment(duringEndsAt, now), now),
    false,
  );
});

test("assignmentMayNeedScheduleCatchUp is false for non-ACTIVE assignment", () => {
  const row = { ...activeDuringAssignment(new Date("2026-01-01"), new Date()), status: "CLOSED" };
  assert.equal(assignmentMayNeedScheduleCatchUp(row, new Date("2026-06-02")), false);
});

test("during expiry at 12:15 advances on first tick after deadline (fake clock)", async () => {
  const duringEndsAt = new Date("2026-06-01T12:15:00.000Z");
  const tickAt = new Date("2026-06-01T12:15:01.000Z");
  let advanceCalls = 0;
  const prisma = {
    evaluationAssignment: {
      findMany: async () => [{ id: assignmentId, companyId }],
      findFirst: async () => ({
        id: assignmentId,
        companyId,
        status: "ACTIVE",
        currentPhase: "DURING",
      }),
      update: async ({ data }) => {
        if (data.currentPhase === "FINAL") {
          advanceCalls += 1;
        }
        return {};
      },
    },
    evaluationAssignmentPhase: {
      updateMany: async () => ({ count: 1 }),
    },
    evaluationCycle: { updateMany: async () => ({ count: 0 }) },
    notification: { create: async (x) => x.data },
    employee: { findMany: async () => [] },
    userCompanyRole: { findMany: async () => [] },
    $transaction: async (fn) => fn(prisma),
  };

  const result = await processDuringPhaseExpirations(prisma, {
    companyId,
    now: tickAt,
    userId: null,
  });

  assert.equal(result.processedCount, 1);
  assert.equal(advanceCalls, 1);
});

test("second consecutive during expiry tick does not double-advance", async () => {
  const tickAt = new Date("2026-06-01T12:16:00.000Z");
  let updates = 0;
  const prisma = {
    evaluationAssignment: {
      findMany: async () => [{ id: assignmentId, companyId }],
      findFirst: async () => null,
      update: async () => {
        updates += 1;
        return {};
      },
    },
    evaluationAssignmentPhase: { updateMany: async () => ({ count: 0 }) },
    $transaction: async (fn) => fn(prisma),
  };

  const result = await processDuringPhaseExpirations(prisma, {
    companyId,
    now: tickAt,
  });
  assert.equal(result.processedCount, 0);
  assert.equal(updates, 0);
});

test("parallel worker tick: lock held skips second processEvaluationPhaseSchedule", async () => {
  let processCalls = 0;
  const prisma = {
    company: { findMany: async () => [{ id: companyId }] },
  };

  const summary = await runEvaluationSchedulerTick(prisma, {
    log: () => {},
    logError: () => {},
    lockFn: async (id, fn) => {
      if (id === companyId) {
        return { status: "skipped", reason: "LOCK_HELD" };
      }
      return { status: "completed", result: await fn() };
    },
    processFn: async () => {
      processCalls += 1;
      return {};
    },
  });

  assert.equal(processCalls, 0);
  assert.equal(summary.outcomes[0].status, "skipped");
});

test("getAssignmentById invokes shared schedule catch-up when during overdue then reloads", async () => {
  const duringEndsAt = new Date("2026-06-01T12:15:00.000Z");
  const now = new Date("2026-06-01T12:20:00.000Z");
  let loads = 0;
  let catchUpCalls = 0;

  const row = {
    id: assignmentId,
    companyId,
    cycleId: "cyc",
    status: "ACTIVE",
    currentPhase: "DURING",
    phases: activeDuringAssignment(duringEndsAt, now).phases.map((p, i) => ({
      id: `ph-${i}`,
      ...p,
    })),
    cycle: {
      id: "cyc",
      companyId,
      status: "ACTIVE",
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-12-31"),
      initialEndsAt: new Date("2026-01-01"),
      duringEndsAt,
      finalEndsAt: new Date("2026-12-31"),
    },
    evaluatee: null,
    evaluatorEmployee: null,
    evaluatorExternal: null,
    relationship: "TOP_DOWN",
    createdAt: now,
    updatedAt: now,
  };

  const prisma = {
    evaluationAssignment: {
      findFirst: async () => {
        loads += 1;
        if (loads === 1) {
          return row;
        }
        return { ...row, currentPhase: "FINAL" };
      },
    },
  };

  const data = await getAssignmentById(prisma, {
    companyId,
    assignmentId,
    now,
    runScheduleCatchUp: async () => {
      catchUpCalls += 1;
      return { status: "completed" };
    },
  });

  assert.equal(catchUpCalls, 1);
  assert.equal(loads, 2);
  assert.equal(data.currentPhase, "FINAL");
});