import assert from "node:assert/strict";
import { test } from "node:test";
import { runEvaluationSchedulerTick } from "../src/modules/evaluations/evaluation-scheduler-tick.service.js";
import {
  CRON_EXPRESSION,
  CRON_TIMEZONE,
  createEvaluationSchedulerWorker,
} from "../src/workers/evaluation-scheduler.worker.js";

test("cron expression is every 5 minutes in Asia/Tehran", () => {
  assert.equal(CRON_EXPRESSION, "*/5 * * * *");
  assert.equal(CRON_TIMEZONE, "Asia/Tehran");
});

test("tick processes only active companies and continues after one failure", async () => {
  const processed = [];
  const prisma = {
    company: {
      findMany: async ({ where }) => {
        assert.equal(where.isActive, true);
        return [{ id: "co-a" }, { id: "co-b" }, { id: "co-c" }];
      },
    },
  };

  const summary = await runEvaluationSchedulerTick(prisma, {
    log: () => {},
    logError: () => {},
    lockFn: async (companyId, fn) => {
      if (companyId === "co-b") {
        throw new Error("boom-b");
      }
      return { status: "completed", result: await fn() };
    },
    processFn: async (_prisma, { companyId }) => {
      processed.push(companyId);
      return { companyId };
    },
  });

  assert.deepEqual(processed, ["co-a", "co-c"]);
  assert.equal(summary.activeCompanyCount, 3);
  assert.equal(summary.outcomes[1].status, "failed");
  assert.equal(summary.outcomes[0].status, "completed");
  assert.equal(summary.outcomes[2].status, "completed");
});

test("tick skips inactive companies because query filters isActive", async () => {
  const prisma = {
    company: {
      findMany: async ({ where }) => {
        assert.deepEqual(where, { isActive: true });
        return [{ id: "active-only" }];
      },
    },
  };
  const processed = [];
  await runEvaluationSchedulerTick(prisma, {
    log: () => {},
    logError: () => {},
    lockFn: async (_id, fn) => ({ status: "completed", result: await fn() }),
    processFn: async (_prisma, { companyId }) => {
      processed.push(companyId);
    },
  });
  assert.deepEqual(processed, ["active-only"]);
});

test("tick skips scheduler when lock is held", async () => {
  let processCalls = 0;
  const prisma = {
    company: {
      findMany: async () => [{ id: "co-lock" }],
    },
  };
  const summary = await runEvaluationSchedulerTick(prisma, {
    log: () => {},
    logError: () => {},
    lockFn: async () => ({ status: "skipped", reason: "LOCK_HELD" }),
    processFn: async () => {
      processCalls += 1;
    },
  });
  assert.equal(processCalls, 0);
  assert.equal(summary.outcomes[0].status, "skipped");
});

test("worker runs a startup tick then registers every-5-minute cron", async () => {
  const reasons = [];
  const cronJobs = [];
  const prisma = {};
  const worker = createEvaluationSchedulerWorker({
    prisma,
    runTick: async () => {
      reasons.push("tick");
      return { activeCompanyCount: 0, outcomes: [] };
    },
    scheduleCron: (expression, _fn, options) => {
      cronJobs.push({ expression, options });
      return { stop: () => {} };
    },
    exitProcess: () => {},
  });

  await worker.start();
  assert.equal(reasons.length, 1);
  assert.equal(cronJobs.length, 1);
  assert.equal(cronJobs[0].expression, "*/5 * * * *");
  assert.equal(cronJobs[0].options.timezone, "Asia/Tehran");
});

test("worker skips overlapping ticks and shutdown waits then disconnects", async () => {
  let releaseTick;
  const tickStarted = new Promise((resolve) => {
    releaseTick = resolve;
  });
  let disconnected = false;
  let stoppedCron = false;
  let exited = false;
  let inFlight = 0;
  let maxInFlight = 0;

  const prisma = {
    $disconnect: async () => {
      disconnected = true;
    },
  };

  const worker = createEvaluationSchedulerWorker({
    prisma,
    runTick: async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await tickStarted;
      inFlight -= 1;
      return { activeCompanyCount: 0, outcomes: [] };
    },
    scheduleCron: () => ({
      stop: () => {
        stoppedCron = true;
      },
    }),
    exitProcess: () => {
      exited = true;
    },
  });

  const first = worker.runScheduledTick("startup");
  const skipped = await worker.runScheduledTick("cron");
  assert.equal(skipped, null);

  const shutdownPromise = worker.shutdown("SIGTERM");
  releaseTick();
  await first;
  await shutdownPromise;

  assert.equal(maxInFlight, 1);
  assert.equal(stoppedCron, false); // start() was not called
  assert.equal(disconnected, true);
  assert.equal(exited, true);
  assert.equal(worker.isShuttingDown(), true);
});

test("shutdown stops cron and rejects new ticks", async () => {
  let ticks = 0;
  const prisma = { $disconnect: async () => {} };
  const worker = createEvaluationSchedulerWorker({
    prisma,
    runTick: async () => {
      ticks += 1;
      return { activeCompanyCount: 0, outcomes: [] };
    },
    scheduleCron: () => ({ stop: () => {} }),
    exitProcess: () => {},
  });
  await worker.start();
  assert.equal(ticks, 1);
  await worker.shutdown("SIGINT");
  const after = await worker.runScheduledTick("cron");
  assert.equal(after, null);
  assert.equal(ticks, 1);
});
