import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAdminGoalsAggregatedNotificationCopy,
  syncAdminGoalsApprovalAggregatedNotifications,
} from "../src/modules/evaluations/evaluation-admin-goals-aggregated-notify.service.js";
import { evaluationNotificationDedupeKey } from "../src/modules/evaluations/evaluation-notification-keys.js";

test("buildAdminGoalsAggregatedNotificationCopy pluralizes count", () => {
  const one = buildAdminGoalsAggregatedNotificationCopy(1);
  assert.match(one.title, /یک تخصیص/);
  const many = buildAdminGoalsAggregatedNotificationCopy(12);
  assert.match(many.body, /12 تخصیص/);
});

test("sync upserts one aggregate per admin and removes when queue empty", async () => {
  const companyId = "co-1";
  const adminUserId = "admin-u";
  const store = new Map();
  let queueCount = 2;

  const tx = {
    evaluationAssignment: {
      count: async () => queueCount,
    },
    userCompanyRole: {
      findMany: async () => [{ userId: adminUserId }],
    },
    notification: {
      deleteMany: async ({ where }) => {
        let removed = 0;
        for (const [key, row] of store.entries()) {
          if (
            row.companyId === where.companyId &&
            row.userId === where.userId &&
            (!where.dedupeKey || row.dedupeKey === where.dedupeKey) &&
            (!where.notificationType ||
              row.notificationType === where.notificationType) &&
            (!where.referenceType || row.referenceType === where.referenceType)
          ) {
            store.delete(key);
            removed += 1;
          }
        }
        return { count: removed };
      },
      upsert: async ({ where, create, update }) => {
        const dedupeKey =
          where.companyId_userId_dedupeKey?.dedupeKey ?? create.dedupeKey;
        const key = `${create.companyId}:${create.userId}:${dedupeKey}`;
        const existing = store.get(key);
        if (existing) {
          store.set(key, { ...existing, ...update });
          return store.get(key);
        }
        store.set(key, { ...create });
        return create;
      },
    },
  };

  const first = await syncAdminGoalsApprovalAggregatedNotifications(tx, {
    companyId,
  });
  assert.equal(first.queueCount, 2);
  assert.equal(first.aggregatesUpserted, 1);
  assert.equal(store.size, 1);

  queueCount = 0;
  const second = await syncAdminGoalsApprovalAggregatedNotifications(tx, {
    companyId,
  });
  assert.equal(second.aggregatesRemoved, 1);
  assert.equal(store.size, 0);
});

test("aggregate dedupe key is stable per company and admin", () => {
  const base = evaluationNotificationDedupeKey.adminGoalsApprovalAggregate("co");
  assert.equal(base, "eval:admin-goals-aggregate:co");
  assert.equal(`${base}:admin:u1`, "eval:admin-goals-aggregate:co:admin:u1");
});

test("two companies keep separate aggregate keys", async () => {
  const upserted = [];
  const tx = {
    evaluationAssignment: {
      count: async ({ where }) => (where.companyId === "co-a" ? 1 : 3),
    },
    userCompanyRole: {
      findMany: async ({ where }) =>
        where.companyId === "co-a"
          ? [{ userId: "u1" }]
          : [{ userId: "u2" }],
    },
    notification: {
      deleteMany: async () => ({ count: 0 }),
      upsert: async ({ create }) => {
        upserted.push(create.dedupeKey);
        return create;
      },
    },
  };

  await syncAdminGoalsApprovalAggregatedNotifications(tx, { companyId: "co-a" });
  await syncAdminGoalsApprovalAggregatedNotifications(tx, { companyId: "co-b" });
  assert.equal(upserted.length, 2);
  assert.notEqual(upserted[0], upserted[1]);
});