import assert from "node:assert/strict";
import { test } from "node:test";
import { getParticipationWorkbench } from "../src/modules/evaluations/evaluation-participation-workbench.service.js";

const companyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const userId = "uuuuuuuu-uuuu-4uuu-8uuu-uuuuuuuuuuuu";
const employeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const duringEndsAt = new Date("2026-06-01T12:15:00.000Z");
const now = new Date("2026-06-01T12:20:00.000Z");

const assignmentRow = (currentPhase) => ({
  id: "asg-1",
  companyId,
  status: "ACTIVE",
  currentPhase,
  evaluateeEmployeeId: employeeId,
  evaluatorEmployeeId: "ev-other",
  phases: [
    {
      phase: "DURING",
      status: currentPhase === "DURING" ? "OPEN" : "CLOSED",
      opensAt: new Date("2026-01-01"),
      closesAt: duringEndsAt,
    },
    {
      phase: "FINAL",
      status: "UPCOMING",
      opensAt: duringEndsAt,
      closesAt: new Date("2026-12-31"),
    },
  ],
  cycle: {
    status: "ACTIVE",
    initialEndsAt: new Date("2026-01-01"),
    duringEndsAt,
    finalEndsAt: new Date("2026-12-31"),
  },
  evaluatee: { id: employeeId, employeeCode: "E1", person: { firstName: "A", lastName: "B" } },
  evaluatorEmployee: {
    id: "ev-other",
    employeeCode: "E2",
    person: { firstName: "C", lastName: "D" },
  },
  evaluatorExternal: null,
});

test("workbench runs schedule catch-up once then reloads assignments", async () => {
  let loads = 0;
  let catchUpCalls = 0;
  const prisma = {
    user: {
      findUnique: async () => ({
        person: { employee: { id: employeeId, companyId } },
      }),
    },
    evaluationAssignment: {
      findMany: async () => {
        loads += 1;
        return loads === 1
          ? [assignmentRow("DURING")]
          : [assignmentRow("FINAL")];
      },
    },
    evaluationSelfAssessment: { findMany: async () => [] },
    evaluationCycle: { findFirst: async () => null },
  };

  const enrichPrisma = {
    ...prisma,
    evaluationGoal: { groupBy: async () => [], findMany: async () => [] },
    evaluationFormResponse: { findMany: async () => [] },
    evaluationResult: { findMany: async () => [] },
    evaluationDevelopmentPlan: { findMany: async () => [] },
  };

  const data = await getParticipationWorkbench(enrichPrisma, {
    companyId,
    userId,
    now,
    runScheduleCatchUp: async () => {
      catchUpCalls += 1;
      return { status: "completed" };
    },
  });

  assert.equal(catchUpCalls, 1);
  assert.equal(loads, 2);
  assert.equal(data.assignments[0].currentPhase, "FINAL");
});

test("workbench skips catch-up when no assignment needs it", async () => {
  let catchUpCalls = 0;
  const prisma = {
    user: {
      findUnique: async () => ({
        person: { employee: { id: employeeId, companyId } },
      }),
    },
    evaluationAssignment: {
      findMany: async () => [assignmentRow("FINAL")],
    },
    evaluationSelfAssessment: { findMany: async () => [] },
    evaluationCycle: { findFirst: async () => null },
    evaluationGoal: { groupBy: async () => [], findMany: async () => [] },
    evaluationFormResponse: { findMany: async () => [] },
    evaluationResult: { findMany: async () => [] },
    evaluationDevelopmentPlan: { findMany: async () => [] },
  };

  await getParticipationWorkbench(prisma, {
    companyId,
    userId,
    now: new Date("2026-06-01T10:00:00.000Z"),
    runScheduleCatchUp: async () => {
      catchUpCalls += 1;
      return { status: "completed" };
    },
  });
  assert.equal(catchUpCalls, 0);
});

test("multiple overdue assignments still trigger a single company catch-up", async () => {
  let catchUpCalls = 0;
  const row = assignmentRow("DURING");
  const prisma = {
    user: {
      findUnique: async () => ({
        person: { employee: { id: employeeId, companyId } },
      }),
    },
    evaluationAssignment: {
      findMany: async () => [
        { ...row, id: "asg-1" },
        { ...row, id: "asg-2" },
      ],
    },
    evaluationSelfAssessment: { findMany: async () => [] },
    evaluationCycle: { findFirst: async () => null },
    evaluationGoal: { groupBy: async () => [], findMany: async () => [] },
    evaluationFormResponse: { findMany: async () => [] },
    evaluationResult: { findMany: async () => [] },
    evaluationDevelopmentPlan: { findMany: async () => [] },
  };

  await getParticipationWorkbench(prisma, {
    companyId,
    userId,
    now,
    runScheduleCatchUp: async () => {
      catchUpCalls += 1;
      return { status: "completed" };
    },
  });
  assert.equal(catchUpCalls, 1);
});