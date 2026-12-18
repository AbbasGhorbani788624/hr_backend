import assert from "node:assert/strict";
import test from "node:test";
import { completeEvaluationCycleIfResolved } from "../src/modules/evaluations/evaluation-cycle-completion.service.js";

const terminalStatuses = ["COMPLETED", "CLOSED", "CANCELLED"];

const createPrisma = ({
  cycleCompanyId = "company-1",
  cycleStatus = "ACTIVE",
  assignments = [],
} = {}) => {
  const cycle = { companyId: cycleCompanyId, status: cycleStatus };
  const calls = [];
  const prisma = {
    evaluationCycle: {
      updateMany: async ({ where, data }) => {
        calls.push({ where, data });
        const allAssignmentsTerminal =
          assignments.length > 0 &&
          assignments.every((status) =>
            where.assignments.every.status.in.includes(status),
          );
        const matches =
          where.id === "cycle-1" &&
          where.companyId === cycle.companyId &&
          where.status === cycle.status &&
          allAssignmentsTerminal &&
          assignments.length > 0;
        if (!matches) {
          return { count: 0 };
        }
        cycle.status = data.status;
        cycle.completedAt = data.completedAt;
        return { count: 1 };
      },
    },
  };

  return { prisma, cycle, calls };
};

test("completes an active cycle when every assignment is terminal", async () => {
  const { prisma, cycle, calls } = createPrisma({
    assignments: terminalStatuses,
  });
  const completedAt = new Date("2026-12-17T09:00:00.000Z");

  const completed = await completeEvaluationCycleIfResolved(prisma, {
    companyId: "company-1",
    cycleId: "cycle-1",
    completedAt,
  });

  assert.equal(completed, true);
  assert.equal(cycle.status, "COMPLETED");
  assert.equal(cycle.completedAt, completedAt);
  assert.deepEqual(calls[0].where.assignments.every.status.in, terminalStatuses);
  assert.deepEqual(calls[0].where.assignments.some, {});
});

test("an unresolved assignment prevents completion", async () => {
  for (const openStatus of ["ACTIVE", "PENDING"]) {
    const { prisma, cycle } = createPrisma({
      assignments: ["CLOSED", openStatus],
    });

    const completed = await completeEvaluationCycleIfResolved(prisma, {
      companyId: "company-1",
      cycleId: "cycle-1",
    });

    assert.equal(completed, false);
    assert.equal(cycle.status, "ACTIVE");
  }
});

test("phase closure and expired deadlines do not complete an open assignment", async () => {
  const { prisma, cycle, calls } = createPrisma({
    assignments: ["ACTIVE"],
  });

  const completed = await completeEvaluationCycleIfResolved(prisma, {
    companyId: "company-1",
    cycleId: "cycle-1",
  });

  assert.equal(completed, false);
  assert.equal(cycle.status, "ACTIVE");
  assert.equal(calls[0].where.initialEndsAt, undefined);
  assert.equal(calls[0].where.duringEndsAt, undefined);
  assert.equal(calls[0].where.finalEndsAt, undefined);
});

test("does not complete a cycle with no assignments", async () => {
  const { prisma, cycle } = createPrisma();

  const completed = await completeEvaluationCycleIfResolved(prisma, {
    companyId: "company-1",
    cycleId: "cycle-1",
  });

  assert.equal(completed, false);
  assert.equal(cycle.status, "ACTIVE");
});

test("completion is idempotent", async () => {
  const { prisma, cycle, calls } = createPrisma({
    assignments: ["COMPLETED", "CLOSED"],
  });

  const first = await completeEvaluationCycleIfResolved(prisma, {
    companyId: "company-1",
    cycleId: "cycle-1",
  });
  const firstCompletedAt = cycle.completedAt;
  const second = await completeEvaluationCycleIfResolved(prisma, {
    companyId: "company-1",
    cycleId: "cycle-1",
  });

  assert.equal(first, true);
  assert.equal(second, false);
  assert.equal(calls.length, 2);
  assert.equal(cycle.status, "COMPLETED");
  assert.equal(cycle.completedAt, firstCompletedAt);
});

test("completion is scoped to the requested company and active cycles", async () => {
  const wrongCompany = createPrisma({ assignments: ["CLOSED"] });
  const wrongCompanyResult = await completeEvaluationCycleIfResolved(
    wrongCompany.prisma,
    { companyId: "company-2", cycleId: "cycle-1" },
  );
  const draftCycle = createPrisma({
    cycleStatus: "DRAFT",
    assignments: ["CLOSED"],
  });
  const draftResult = await completeEvaluationCycleIfResolved(draftCycle.prisma, {
    companyId: "company-1",
    cycleId: "cycle-1",
  });

  assert.equal(wrongCompanyResult, false);
  assert.equal(wrongCompany.cycle.status, "ACTIVE");
  assert.equal(draftResult, false);
  assert.equal(draftCycle.cycle.status, "DRAFT");
  assert.equal(wrongCompany.calls[0].where.companyId, "company-2");
});
