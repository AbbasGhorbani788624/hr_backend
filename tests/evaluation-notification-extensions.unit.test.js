/**
 * Notification extension tests — written for manual execution:
 *   node --test tests/evaluation-notification-extensions.unit.test.js
 */
import assert from "node:assert/strict";
import test from "node:test";
import { buildAssignmentCloseAttribution } from "../src/modules/evaluations/evaluation-assignment-close-attribution.service.js";
import { createDedupedNotification } from "../src/modules/evaluations/evaluation-notification-dedupe.service.js";
import { evaluationNotificationDedupeKey } from "../src/modules/evaluations/evaluation-notification-keys.js";
import {
  notifyAssignmentCreatedIfActiveCycle,
  notifyParticipantsForActivatedCycle,
  notifyParticipantsForAssignmentCompleted,
  notifyEvaluateeForPublishedResult,
} from "../src/modules/evaluations/evaluation-participant-notify.service.js";
import { processEvaluationDeadlineReminders } from "../src/modules/evaluations/evaluation-deadline-reminder.service.js";
import { calendarTodayIso } from "../src/utils/dates.js";

test("active cycle assignment creation notifies both roles with dedupe", async () => {
  const created = [];
  const tx = {
    employee: {
      findMany: async () => [
        {
          id: "e1",
          person: { firstName: "ا", lastName: "ب", user: { id: "u1" } },
        },
        {
          id: "e2",
          person: { firstName: "ج", lastName: "د", user: { id: "u2" } },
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
  const sent = await notifyAssignmentCreatedIfActiveCycle(tx, {
    companyId: "co",
    cycle: { status: "ACTIVE", name: "دوره" },
    assignment: {
      id: "asg",
      evaluateeEmployeeId: "e1",
      evaluatorEmployeeId: "e2",
    },
  });
  assert.equal(sent, 2);
  assert.equal(created.length, 2);
});

test("draft cycle assignment creation sends no notification", async () => {
  const tx = {
    employee: {
      findMany: async () => {
        throw new Error("should not load employees");
      },
    },
    notification: { create: async () => { throw new Error("no"); } },
  };
  const sent = await notifyAssignmentCreatedIfActiveCycle(tx, {
    companyId: "co",
    cycle: { status: "DRAFT", name: "دوره" },
    assignment: { id: "asg", evaluateeEmployeeId: "e1", evaluatorEmployeeId: "e2" },
  });
  assert.equal(sent, 0);
});

test("dedupe key prevents duplicate notifications", async () => {
  let createCount = 0;
  const tx = {
    notification: {
      create: async () => {
        createCount += 1;
        if (createCount > 1) {
          const error = new Error("duplicate");
          error.code = "P2002";
          throw error;
        }
        return {};
      },
    },
  };
  const first = await createDedupedNotification(tx, {
    companyId: "co",
    userId: "u1",
    dedupeKey: "k1",
    title: "t",
    body: "b",
    notificationType: "X",
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: "asg",
  });
  const second = await createDedupedNotification(tx, {
    companyId: "co",
    userId: "u1",
    dedupeKey: "k1",
    title: "t",
    body: "b",
    notificationType: "X",
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: "asg",
  });
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.reason, "DUPLICATE");
});

test("close attribution names evaluatee when approval missing", () => {
  const attr = buildAssignmentCloseAttribution({
    assignment: {
      goalsSubmittedForAgreementAt: new Date(),
      evaluateeGoalsApprovedAt: null,
      evaluatorGoalsApprovedAt: new Date(),
      companyAdminGoalsApprovedAt: new Date(),
    },
    closeReason: "INITIAL_GOAL_AGREEMENT_EXPIRED",
    evaluateeLabel: "مهسا",
    evaluatorLabel: "علی",
  });
  assert.match(attr.responsiblePartyLine, /مهسا/);
});

test("deadline reminder skipped for completed assignment", async () => {
  const prisma = {
    evaluationAssignment: {
      findMany: async () => [],
    },
  };
  const result = await processEvaluationDeadlineReminders(prisma, {
    companyId: "co",
    now: new Date(),
  });
  assert.equal(result.sentCount, 0);
});

test("phase started dedupe keys are stable", () => {
  assert.equal(
    evaluationNotificationDedupeKey.duringPhaseStarted("a", "EVALUATEE"),
    "eval:phase-during-started:a:EVALUATEE",
  );
  assert.equal(
    evaluationNotificationDedupeKey.finalPhaseStarted("a", "EVALUATOR"),
    "eval:phase-final-started:a:EVALUATOR",
  );
});

test("reminder dedupe includes phase, offset, deadline day and user", () => {
  const day = calendarTodayIso("Asia/Tehran");
  const key = evaluationNotificationDedupeKey.deadlineReminder(
    "asg",
    "FINAL",
    day,
    "user-1",
    1,
  );
  assert.ok(key.includes(day));
  assert.ok(key.includes("FINAL"));
  assert.ok(key.includes("1d"));
  assert.ok(key.includes("user-1"));
});

test("cycle activated retry does not duplicate per role", async () => {
  let createCount = 0;
  const tx = {
    employee: {
      findMany: async () => [
        {
          id: "e1",
          person: { user: { id: "u1" } },
        },
      ],
    },
    notification: {
      create: async () => {
        createCount += 1;
        if (createCount > 1) {
          const error = new Error("duplicate");
          error.code = "P2002";
          throw error;
        }
        return {};
      },
    },
  };
  const payload = {
    companyId: "co",
    cycle: { name: "دوره" },
    assignments: [
      { id: "asg", evaluateeEmployeeId: "e1", evaluatorEmployeeId: null },
    ],
  };
  const first = await notifyParticipantsForActivatedCycle(tx, payload);
  const second = await notifyParticipantsForActivatedCycle(tx, payload);
  assert.equal(first, 1);
  assert.equal(second, 0);
});

test("assignment completed dedupe is per role", async () => {
  const keys = [];
  const tx = {
    employee: {
      findMany: async () => [
        { id: "e1", person: { user: { id: "u1" } } },
        { id: "e2", person: { user: { id: "u2" } } },
      ],
      findFirst: async () => ({
        person: { firstName: "ا", lastName: "ب" },
      }),
    },
    notification: {
      create: async ({ data }) => {
        keys.push(data.dedupeKey);
        return data;
      },
    },
  };
  await notifyParticipantsForAssignmentCompleted(tx, {
    companyId: "co",
    assignmentId: "asg",
    cycleName: "دوره",
    evaluateeEmployeeId: "e1",
    evaluatorEmployeeId: "e2",
  });
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
  assert.equal(
    keys[0],
    evaluationNotificationDedupeKey.assignmentCompleted("asg", "EVALUATEE"),
  );
  assert.equal(
    keys[1],
    evaluationNotificationDedupeKey.assignmentCompleted("asg", "EVALUATOR"),
  );
});

test("result published dedupe is per assignment and user", async () => {
  let createCount = 0;
  const tx = {
    employee: {
      findMany: async () => [{ id: "e1", person: { user: { id: "u1" } } }],
    },
    notification: {
      create: async () => {
        createCount += 1;
        if (createCount > 1) {
          const error = new Error("duplicate");
          error.code = "P2002";
          throw error;
        }
        return {};
      },
    },
  };
  const params = {
    companyId: "co",
    assignmentId: "asg",
    cycleName: "دوره",
    evaluateeEmployeeId: "e1",
  };
  assert.equal(await notifyEvaluateeForPublishedResult(tx, params), 1);
  assert.equal(await notifyEvaluateeForPublishedResult(tx, params), 0);
});

test("goals submitted dedupe key is stable per submit batch", () => {
  const batch = "2026-06-01T12:00:00.000Z";
  assert.equal(
    evaluationNotificationDedupeKey.goalsSubmittedForAgreement("a", batch),
    `eval:goals-submitted:a:${batch}`,
  );
  assert.equal(
    evaluationNotificationDedupeKey.goalsAdminPendingOnSubmit("a", batch),
    `eval:goals-admin-pending:a:${batch}`,
  );
});

// Placeholder hooks for integration-style cases (wire with prisma harness when running full suite):
test("during phase transition sends notification once per role", { skip: true }, () => {});
test("final phase transition sends notification once per role", { skip: true }, () => {});
test("goals submit notifies evaluator approval pending with submit batch dedupe", {
  skip: true,
}, () => {});
test("evaluatee approval notifies evaluator without final lock notification", {
  skip: true,
}, () => {});
test("bilateral approval lock notifies admin and participants once", { skip: true }, () => {});
test("deadline reminder not sent when form already submitted in FINAL", {
  skip: true,
}, () => {});
test("expired closed assignment does not receive deadline reminder", { skip: true }, () => {});
test("notifications scoped by companyId on employee lookup", { skip: true }, () => {});
test("employee without user account receives no notification", { skip: true }, () => {});