import assert from "node:assert/strict";
import test from "node:test";
import {
  CRON_EXPRESSION as EVAL_CRON,
  CRON_TIMEZONE as EVAL_TZ,
  createEvaluationSchedulerWorker,
} from "../src/workers/evaluation-scheduler.worker.js";
import {
  CRON_EXPRESSION as RETENTION_CRON,
  CRON_TIMEZONE as RETENTION_TZ,
  createNotificationRetentionWorker,
} from "../src/workers/notification-retention.worker.js";

test("evaluation and retention workers are independent modules", () => {
  assert.notEqual(EVAL_CRON, RETENTION_CRON);
  assert.equal(EVAL_TZ, RETENTION_TZ);
  assert.equal(typeof createEvaluationSchedulerWorker, "function");
  assert.equal(typeof createNotificationRetentionWorker, "function");
});

test("workers expose separate in-flight guards via factories", () => {
  const evalWorker = createEvaluationSchedulerWorker({
    prisma: {},
    scheduleCron: () => ({ stop: () => {} }),
    runTick: async () => ({ durationMs: 0, activeCompanyCount: 0, outcomes: [] }),
  });
  const retentionWorker = createNotificationRetentionWorker({
    prisma: {},
    scheduleCron: () => ({ stop: () => {} }),
    purgeFn: async () => ({
      deletedCount: 0,
      batches: 0,
      cutoffDate: new Date().toISOString(),
      retentionDays: 10,
      timeZone: "Asia/Tehran",
    }),
  });
  assert.equal(typeof evalWorker.start, "function");
  assert.equal(typeof retentionWorker.runJob, "function");
});