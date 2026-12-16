import assert from "node:assert/strict";
import test from "node:test";
import {
  createEvaluationCycle,
  updateEvaluationCycle,
} from "../src/modules/evaluations/evaluation-cycle.service.js";

const persianSchedule = {
  name: "دوره آزمایشی",
  startDate: "۲۰۲۶-۱۲-۱۶",
  endDate: "۲۰۲۶-۱۲-۱۶",
  initialEndsAt: "۲۰۲۶-۱۲-۱۶T۱۱:۱۰:۰۰.۰۰۰Z",
  duringEndsAt: "۲۰۲۶-۱۲-۱۶T۱۱:۳۰:۰۰.۰۰۰Z",
  finalEndsAt: "۲۰۲۶-۱۲-۱۶T۱۱:۴۵:۰۰.۰۰۰Z",
};

const createTransaction = (evaluationCycle) => ({
  evaluationCycle,
  auditLog: { create: async () => ({}) },
});

test("create normalizes Persian cycle dates to Prisma Date values", async () => {
  let createData;
  const tx = createTransaction({
    findFirst: async () => null,
    create: async ({ data }) => {
      createData = data;
      return { ...data, id: "cycle-1", _count: { assignments: 0 } };
    },
  });
  const prisma = { $transaction: async (callback) => callback(tx) };

  await createEvaluationCycle(prisma, {
    companyId: "company-1",
    userId: "user-1",
    body: persianSchedule,
  });

  assert.equal(createData.startDate.toISOString(), "2026-12-16T00:00:00.000Z");
  assert.equal(createData.endDate.toISOString(), "2026-12-16T00:00:00.000Z");
  assert.equal(
    createData.initialEndsAt.toISOString(),
    "2026-12-16T11:10:00.000Z",
  );
  assert.equal(
    createData.duringEndsAt.toISOString(),
    "2026-12-16T11:30:00.000Z",
  );
});

test("update normalizes Persian cycle dates to Prisma Date values", async () => {
  const current = {
    id: "cycle-1",
    status: "DRAFT",
    startDate: new Date("2026-12-16T00:00:00.000Z"),
    endDate: new Date("2026-12-16T00:00:00.000Z"),
    initialEndsAt: new Date("2026-12-16T11:10:00.000Z"),
    duringEndsAt: new Date("2026-12-16T11:30:00.000Z"),
    finalEndsAt: new Date("2026-12-16T11:45:00.000Z"),
  };
  let updateData;
  const tx = createTransaction({
    update: async ({ data }) => {
      updateData = data;
      return { ...current, ...data, _count: { assignments: 0 } };
    },
  });
  const prisma = {
    evaluationCycle: { findFirst: async () => current },
    $transaction: async (callback) => callback(tx),
  };

  await updateEvaluationCycle(prisma, {
    companyId: "company-1",
    cycleId: current.id,
    userId: "user-1",
    body: { ...persianSchedule, endDate: "۲۰۲۶-۱۲-۱۷" },
  });

  assert.equal(updateData.startDate.toISOString(), "2026-12-16T00:00:00.000Z");
  assert.equal(updateData.endDate.toISOString(), "2026-12-17T00:00:00.000Z");
  assert.equal(
    updateData.initialEndsAt.toISOString(),
    "2026-12-16T11:10:00.000Z",
  );
});
