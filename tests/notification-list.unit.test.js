import assert from "node:assert/strict";
import test from "node:test";
import {
  buildNotificationListWhere,
  isActionRequiredNotificationType,
  normalizeNotificationListFilter,
} from "../src/modules/notifications/notification-action-required.js";
import { listNotificationsForUser } from "../src/modules/notifications/notification.service.js";

test("normalizeNotificationListFilter defaults unknown to all", () => {
  assert.equal(normalizeNotificationListFilter(undefined), "all");
  assert.equal(normalizeNotificationListFilter("bogus"), "all");
  assert.equal(normalizeNotificationListFilter("unread"), "unread");
  assert.equal(normalizeNotificationListFilter("action_required"), "action_required");
});

test("buildNotificationListWhere applies unread and action filters", () => {
  assert.deepEqual(buildNotificationListWhere("u1", "all"), { userId: "u1" });
  assert.deepEqual(buildNotificationListWhere("u1", "unread"), {
    userId: "u1",
    isRead: false,
  });
  assert.deepEqual(
    buildNotificationListWhere("u1", "action_required").notificationType.in.length,
    4,
  );
});

test("isActionRequiredNotificationType matches workflow types", () => {
  assert.equal(
    isActionRequiredNotificationType("EVALUATION_GOALS_APPROVAL_PENDING"),
    true,
  );
  assert.equal(
    isActionRequiredNotificationType("EVALUATION_CYCLE_ACTIVATED"),
    false,
  );
});

test("listNotificationsForUser applies filter and maps actionRequired", async () => {
  let findArgs = null;
  const prisma = {
    notification: {
      findMany: async (args) => {
        findArgs = args;
        return [
          {
            id: "n2",
            companyId: "c",
            title: "t2",
            body: null,
            notificationType: "EVALUATION_GOALS_APPROVAL_PENDING",
            referenceType: "EVALUATION_ASSIGNMENT",
            referenceId: "a",
            isRead: false,
            readAt: null,
            createdAt: new Date("2026-01-02T00:00:00.000Z"),
          },
        ];
      },
      count: async () => 3,
    },
  };

  const page = await listNotificationsForUser(prisma, {
    userId: "user-1",
    limit: 10,
    filter: "action_required",
  });
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].actionRequired, true);
  assert.equal(page.unreadCount, 3);
  assert.equal(findArgs.where.userId, "user-1");
  assert.ok(findArgs.where.notificationType.in.includes("EVALUATION_DEADLINE_REMINDER"));
});