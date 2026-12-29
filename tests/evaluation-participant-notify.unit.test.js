import assert from "node:assert/strict";
import test from "node:test";
import { formatEvaluationCloseReasonNotice } from "../src/modules/evaluations/evaluation-close-reason-copy.js";
import {
  notifyEvaluateeForGoalsSubmittedForAgreement,
  notifyEvaluateeForPublishedResult,
  notifyParticipantsForActivatedCycle,
} from "../src/modules/evaluations/evaluation-participant-notify.service.js";

test("formatEvaluationCloseReasonNotice prefers detail text", () => {
  const line = formatEvaluationCloseReasonNotice(
    "PHASE_TASKS_INCOMPLETE",
    "مهلت مرحله نهایی: فرم نهایی ارسال نشده بود",
  );
  assert.match(line, /علت:/);
  assert.match(line, /فرم نهایی ارسال نشده/);
});

test("notifyParticipantsForActivatedCycle sends role-specific bodies", async () => {
  const created = [];
  const tx = {
    employee: {
      findMany: async () => [
        {
          id: "emp-evaluatee",
          person: { user: { id: "user-evaluatee" } },
        },
        {
          id: "emp-evaluator",
          person: { user: { id: "user-evaluator" } },
        },
      ],
    },
    notification: {
      create: async ({ data }) => {
        created.push(data);
        return data;
      },
    },
  };

  const sent = await notifyParticipantsForActivatedCycle(tx, {
    companyId: "co-1",
    cycle: { name: "دوره بهار" },
    assignments: [
      {
        id: "asg-1",
        evaluateeEmployeeId: "emp-evaluatee",
        evaluatorEmployeeId: "emp-evaluator",
      },
    ],
  });

  assert.equal(sent, 2);
  assert.equal(created.length, 2);
  assert.ok(
    created.some(
      (row) =>
        row.userId === "user-evaluatee" &&
        String(row.body).includes("ارزیابی‌شونده"),
    ),
  );
  assert.ok(
    created.some(
      (row) =>
        row.userId === "user-evaluator" && String(row.body).includes("ارزیاب"),
    ),
  );
  assert.ok(
    created.every(
      (row) =>
        row.dedupeKey?.startsWith("eval:cycle-activated:asg-1:") &&
        row.dedupeKey?.length > 0,
    ),
  );
});

test("notifyEvaluateeForGoalsSubmittedForAgreement targets evaluatee user", async () => {
  const created = [];
  const tx = {
    employee: {
      findMany: async () => [
        {
          id: "emp-evaluatee",
          person: {
            firstName: "مهسا",
            lastName: "کرمانی",
            user: { id: "user-evaluatee" },
          },
        },
        {
          id: "emp-evaluator",
          person: {
            firstName: "علی",
            lastName: "رضایی",
            user: { id: "user-evaluator" },
          },
        },
      ],
    },
    notification: {
      create: async ({ data }) => {
        created.push(data);
        return data;
      },
    },
  };

  const sent = await notifyEvaluateeForGoalsSubmittedForAgreement(tx, {
    companyId: "co-1",
    assignmentId: "asg-1",
    cycleName: "دوره ۱۴۰۴",
    evaluateeEmployeeId: "emp-evaluatee",
    evaluatorEmployeeId: "emp-evaluator",
    submitBatch: "2026-01-01T00:00:00.000Z",
  });

  assert.equal(sent, 1);
  assert.equal(created.length, 1);
  assert.equal(created[0].userId, "user-evaluatee");
  assert.equal(
    created[0].notificationType,
    "EVALUATION_GOALS_SUBMITTED_FOR_AGREEMENT",
  );
  assert.match(String(created[0].body), /اهداف عملکردی/);
  assert.match(String(created[0].body), /علی رضایی/);
  assert.equal(
    created[0].dedupeKey,
    "eval:goals-submitted:asg-1:2026-01-01T00:00:00.000Z",
  );
});

test("notifyEvaluateeForPublishedResult skips without linked user", async () => {
  const tx = {
    employee: { findMany: async () => [] },
    notification: {
      create: async () => {
        throw new Error("should not create");
      },
    },
  };

  const sent = await notifyEvaluateeForPublishedResult(tx, {
    companyId: "co-1",
    assignmentId: "asg-1",
    cycleName: "دوره",
    evaluateeEmployeeId: "emp-1",
  });

  assert.equal(sent, 0);
});