import assert from "node:assert/strict";
import test from "node:test";
import { EVALUATION_DEADLINE_REMINDER_DAYS_BEFORE } from "../src/modules/evaluations/evaluation-notification-keys.js";
import { buildDeadlineReminderCopy } from "../src/modules/evaluations/evaluation-notification-copy.service.js";
import { processEvaluationDeadlineReminders } from "../src/modules/evaluations/evaluation-deadline-reminder.service.js";
import { addCalendarDaysIso, calendarTodayInZone } from "../src/modules/evaluations/evaluation-reminder-calendar.js";

test("deadline reminder offset is one day before", () => {
  assert.equal(EVALUATION_DEADLINE_REMINDER_DAYS_BEFORE, 1);
});

test("buildDeadlineReminderCopy uses one day in body", () => {
  const copy = buildDeadlineReminderCopy({
    phase: "INITIAL",
    cycleLabel: "دوره",
    role: "EVALUATEE",
    deadlineLabel: "2026-03-10",
    daysBefore: 1,
  });
  assert.match(copy.body, /۱ روز/);
  assert.doesNotMatch(copy.body, /۳ روز/);
});

test("processEvaluationDeadlineReminders sends exactly one day before Tehran deadline", async () => {
  const timeZone = "Asia/Tehran";
  const today = calendarTodayInZone(
    new Date("2026-03-09T12:00:00.000Z"),
    timeZone,
  );
  const deadlineDay = addCalendarDaysIso(today, 1);
  const deadline = new Date(`${deadlineDay}T15:00:00.000Z`);
  const createdKeys = [];

  const prisma = {
    evaluationAssignment: {
      findMany: async ({ where }) => {
        const phase = where.currentPhase;
        if (phase !== "INITIAL") {
          return [];
        }
        return [
          {
            id: "asg-1",
            companyId: "co",
            status: "ACTIVE",
            currentPhase: "INITIAL",
            evaluateeEmployeeId: "e1",
            evaluatorEmployeeId: "e2",
            cycle: {
              id: "c1",
              name: "دوره",
              initialEndsAt: deadline,
              duringEndsAt: null,
              finalEndsAt: null,
            },
          },
        ];
      },
    },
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
        createdKeys.push(data.dedupeKey);
        return data;
      },
    },
  };

  const result = await processEvaluationDeadlineReminders(prisma, {
    companyId: "co",
    now: new Date("2026-03-09T12:00:00.000Z"),
    timeZone,
  });

  assert.equal(result.sentCount, 2);
  assert.ok(createdKeys.every((key) => key.includes(":1d:")));
  assert.equal(result.reminderTargetDeadlineDay, deadlineDay);
});

test("no reminder two or three days before deadline", async () => {
  const timeZone = "Asia/Tehran";
  const today = calendarTodayInZone(
    new Date("2026-03-07T12:00:00.000Z"),
    timeZone,
  );
  const deadlineDay = addCalendarDaysIso(today, 3);
  const deadline = new Date(`${deadlineDay}T12:00:00.000Z`);

  const prisma = {
    evaluationFormResponse: {
      findMany: async () => [],
    },
    evaluationAssignment: {
      findMany: async () => [
        {
          id: "asg-1",
          companyId: "co",
          status: "ACTIVE",
          currentPhase: "INITIAL",
          evaluateeEmployeeId: "e1",
          evaluatorEmployeeId: null,
          cycle: {
            name: "دوره",
            initialEndsAt: deadline,
            duringEndsAt: null,
            finalEndsAt: null,
          },
        },
      ],
    },
    employee: { findMany: async () => [] },
    notification: {
      create: async () => {
        throw new Error("should not notify");
      },
    },
  };

  const result = await processEvaluationDeadlineReminders(prisma, {
    companyId: "co",
    now: new Date("2026-03-07T12:00:00.000Z"),
    timeZone,
  });
  assert.equal(result.sentCount, 0);
});

test("duplicate worker run does not create second notification", async () => {
  const timeZone = "Asia/Tehran";
  const today = calendarTodayInZone(
    new Date("2026-03-09T12:00:00.000Z"),
    timeZone,
  );
  const deadlineDay = addCalendarDaysIso(today, 1);
  const deadline = new Date(`${deadlineDay}T15:00:00.000Z`);
  let createCount = 0;

  const prisma = {
    evaluationFormResponse: {
      findMany: async () => [],
    },
    evaluationAssignment: {
      findMany: async () => [
        {
          id: "asg-1",
          companyId: "co",
          status: "ACTIVE",
          currentPhase: "INITIAL",
          evaluateeEmployeeId: "e1",
          evaluatorEmployeeId: null,
          cycle: {
            name: "دوره",
            initialEndsAt: deadline,
            duringEndsAt: null,
            finalEndsAt: null,
          },
        },
      ],
    },
    employee: {
      findMany: async () => [
        { id: "e1", person: { firstName: "ا", lastName: "ب", user: { id: "u1" } } },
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

  const params = {
    companyId: "co",
    now: new Date("2026-03-09T12:00:00.000Z"),
    timeZone,
  };
  const first = await processEvaluationDeadlineReminders(prisma, params);
  const second = await processEvaluationDeadlineReminders(prisma, params);
  assert.equal(first.sentCount, 1);
  assert.equal(second.sentCount, 0);
  assert.equal(second.deduplicatedCount, 1);
});