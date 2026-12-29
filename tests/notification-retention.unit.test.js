import assert from "node:assert/strict";
import test from "node:test";
import {
  isoDateInTimeZone,
  readNotificationRetentionCutoffInstant,
} from "../src/modules/evaluations/evaluation-reminder-calendar.js";
import {
  buildReadNotificationRetentionWhere,
  NOTIFICATION_RETENTION_READ_DAYS,
  purgeStaleReadNotifications,
} from "../src/modules/notifications/notification-retention.service.js";

const TZ = "Asia/Tehran";

test("buildReadNotificationRetentionWhere keeps action-required types", () => {
  const cutoff = new Date("2025-01-01T00:00:00.000Z");
  const where = buildReadNotificationRetentionWhere(cutoff);
  assert.equal(where.isRead, true);
  assert.ok(where.OR[1].notificationType.notIn.includes("EVALUATION_DEADLINE_REMINDER"));
});

test("retention cutoff uses Tehran calendar (10 days)", () => {
  const now = new Date("2026-01-11T12:00:00.000Z");
  const cutoff = readNotificationRetentionCutoffInstant(
    now,
    NOTIFICATION_RETENTION_READ_DAYS,
    TZ,
  );
  const todayTehran = isoDateInTimeZone(now, TZ);
  assert.ok(todayTehran);
  const oldDay = new Date(cutoff.getTime() - 60_000);
  assert.equal(isoDateInTimeZone(oldDay, TZ) < isoDateInTimeZone(cutoff, TZ), true);
});

test("purge deletes read FYI older than 10 Tehran days", async () => {
  const now = new Date("2026-01-11T20:00:00.000Z");
  const cutoff = readNotificationRetentionCutoffInstant(now, 10, TZ);
  const stale = new Date(cutoff.getTime() - 86_400_000);
  const fresh = new Date(cutoff.getTime() + 60_000);

  const rows = [
    { id: "stale-read-fyi", createdAt: stale, type: "EVALUATION_CYCLE_ACTIVATED" },
    { id: "fresh-read-fyi", createdAt: fresh, type: "EVALUATION_CYCLE_ACTIVATED" },
    { id: "stale-unread", createdAt: stale, type: "EVALUATION_CYCLE_ACTIVATED", unread: true },
    {
      id: "stale-read-action",
      createdAt: stale,
      type: "EVALUATION_DEADLINE_REMINDER",
    },
  ];

  const prisma = {
    notification: {
      findMany: async ({ where, take }) => {
        const eligible = rows.filter((row) => {
          if (row.unread) {
            return false;
          }
          if (row.createdAt >= where.createdAt.lt) {
            return false;
          }
          const type = row.type;
          if (type && where.OR[1].notificationType.notIn.includes(type)) {
            return false;
          }
          return true;
        });
        return eligible.slice(0, take).map((row) => ({ id: row.id }));
      },
      deleteMany: async ({ where }) => ({ count: where.id.in.length }),
    },
  };

  const result = await purgeStaleReadNotifications(prisma, {
    now,
    retentionDays: 10,
    batchSize: 500,
    timeZone: TZ,
  });
  assert.equal(result.deletedCount, 1);
  assert.equal(result.retentionDays, 10);
  assert.equal(result.timeZone, TZ);
});

test("purgeStaleReadNotifications deletes in batches until empty", async () => {
  const deleted = [];
  const prisma = {
    notification: {
      findMany: async ({ take }) => {
        if (deleted.length >= 2) {
          return [];
        }
        return [{ id: `n-${deleted.length + 1}` }];
      },
      deleteMany: async ({ where }) => {
        deleted.push(...where.id.in);
        return { count: where.id.in.length };
      },
    },
  };

  const result = await purgeStaleReadNotifications(prisma, {
    now: new Date("2026-07-01T00:00:00.000Z"),
    retentionDays: 10,
    batchSize: 1,
    timeZone: TZ,
  });
  assert.equal(result.deletedCount, 2);
  assert.equal(result.batches, 2);
});