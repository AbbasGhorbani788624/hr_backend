import assert from "node:assert/strict";
import { test } from "node:test";
import { processAdminGoalsApprovalReminders } from "../src/modules/evaluations/evaluation-admin-goals-approval-reminder.service.js";
import { resolveInitialPhaseExpiryCloseDetail } from "../src/modules/evaluations/evaluation-initial-expiry.service.js";

test("processAdminGoalsApprovalReminders notifies admins 3 days before initial end", async () => {
  const notifications = [];
  const initialEndsAt = new Date("2026-03-10T20:00:00.000Z");
  const prisma = {
    evaluationAssignment: {
      findMany: async () => [
        {
          id: "assign-1",
          companyId: "co-1",
          evaluateeEmployeeId: "emp-1",
          goalsSubmittedForAgreementAt: new Date(),
          evaluatorGoalsApprovedAt: new Date(),
          companyAdminGoalsApprovedAt: null,
          cycle: { name: "دوره", initialEndsAt, status: "ACTIVE" },
        },
      ],
      count: async () => 1,
    },
    evaluationGoal: {
      count: async () => 2,
    },
    employee: {
      findFirst: async () => ({
        person: { firstName: "علی", lastName: "رضایی" },
      }),
    },
    userCompanyRole: {
      findMany: async () => [{ userId: "admin-1" }],
    },
    notification: {
      findFirst: async () => null,
      create: async ({ data }) => {
        notifications.push(data);
        return data;
      },
      deleteMany: async () => ({ count: 0 }),
      upsert: async ({ create }) => create,
    },
  };

  const result = await processAdminGoalsApprovalReminders(prisma, {
    companyId: "co-1",
    now: new Date("2026-03-07T12:00:00.000Z"),
    timeZone: "UTC",
  });
  assert.equal(result.sentCount, 1);
  assert.match(notifications[0].body, /تأیید مدیر شرکت|اهداف عملکردی/);
});

test("resolveInitialPhaseExpiryCloseDetail names missing admin approval", async () => {
  const prisma = {
    evaluationGoal: { count: async () => 1 },
  };
  const detail = await resolveInitialPhaseExpiryCloseDetail(prisma, {
    companyId: "co",
    assignmentId: "a",
    assignment: {
      goalsSubmittedForAgreementAt: new Date(),
      evaluatorGoalsApprovedAt: new Date(),
      companyAdminGoalsApprovedAt: null,
      evaluateeGoalsApprovedAt: null,
    },
  });
  assert.match(detail, /مدیر شرکت/);
});