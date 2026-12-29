import assert from "node:assert/strict";
import test from "node:test";
import {
  addCalendarDaysIso,
  calendarDayDiff,
  dateTimeBoundsForCalendarSpan,
  daysBeforeDeadline,
  readNotificationRetentionCutoffInstant,
} from "../src/modules/evaluations/evaluation-reminder-calendar.js";
import { NOTIFICATION_RETENTION_READ_DAYS } from "../src/modules/notifications/notification-retention.service.js";

test("addCalendarDaysIso advances calendar days", () => {
  assert.equal(addCalendarDaysIso("2026-01-01", 3), "2026-01-04");
});

test("daysBeforeDeadline uses calendar day diff in time zone", () => {
  const now = new Date("2026-01-01T12:00:00.000Z");
  const deadline = new Date("2026-01-02T12:00:00.000Z");
  assert.equal(daysBeforeDeadline(now, deadline, "UTC"), 1);
});

test("readNotificationRetentionCutoffInstant aligns with retention days", () => {
  const now = new Date("2026-06-15T10:00:00.000Z");
  const cutoff = readNotificationRetentionCutoffInstant(
    now,
    NOTIFICATION_RETENTION_READ_DAYS,
    "Asia/Tehran",
  );
  assert.ok(cutoff instanceof Date);
});

test("dateTimeBoundsForCalendarSpan returns gte lt", () => {
  const { gte, lt } = dateTimeBoundsForCalendarSpan("2026-06-01", "2026-06-03");
  assert.ok(gte < lt);
  assert.equal(calendarDayDiff("2026-06-01", "2026-06-03"), 2);
});