import "dotenv/config";
import { fileURLToPath } from "node:url";
import path from "node:path";
import cron from "node-cron";
import { PrismaClient } from "@prisma/client";
import { purgeStaleReadNotifications } from "../modules/notifications/notification-retention.service.js";

const workerLog = (message, extra = {}) => {
  console.info(
    JSON.stringify({
      component: "notification-retention-worker",
      message,
      ...extra,
    }),
  );
};

const workerLogError = (message, extra = {}) => {
  console.error(
    JSON.stringify({
      component: "notification-retention-worker",
      message,
      ...extra,
    }),
  );
};

/** Daily 03:15 Asia/Tehran */
export const CRON_EXPRESSION = "15 3 * * *";
export const CRON_TIMEZONE = "Asia/Tehran";

export const createNotificationRetentionWorker = ({
  prisma,
  purgeFn = purgeStaleReadNotifications,
  scheduleCron = cron.schedule,
  exitProcess = (code) => process.exit(code),
} = {}) => {
  let cronTask = null;
  let jobInFlight = null;

  const runJob = async (reason) => {
    if (jobInFlight) {
      workerLog("job_skipped_in_flight", { reason });
      return null;
    }
    const startedAt = Date.now();
    workerLog("job_start", { reason });
    jobInFlight = (async () => {
      try {
        const result = await purgeFn(prisma, { now: new Date() });
        workerLog("job_completed", {
          reason,
          durationMs: Date.now() - startedAt,
          deletedCount: result.deletedCount,
          batches: result.batches,
          cutoffDate: result.cutoffDate,
        });
        return result;
      } catch (error) {
        workerLogError("job_failed", {
          reason,
          durationMs: Date.now() - startedAt,
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      } finally {
        jobInFlight = null;
      }
    })();
    return jobInFlight;
  };

  const start = async () => {
    workerLog("worker_start");
    cronTask = scheduleCron(
      CRON_EXPRESSION,
      () => {
        void runJob("cron");
      },
      { timezone: CRON_TIMEZONE },
    );
    workerLog("cron_registered", {
      expression: CRON_EXPRESSION,
      timezone: CRON_TIMEZONE,
    });
  };

  const stop = async () => {
    if (cronTask) {
      cronTask.stop();
      cronTask = null;
    }
    if (jobInFlight) {
      await jobInFlight;
    }
    workerLog("worker_stopped");
  };

  return { start, stop, runJob };
};

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const prisma = new PrismaClient();
  const worker = createNotificationRetentionWorker({ prisma });
  const shutdown = async (signal) => {
    workerLog("shutdown", { signal });
    await worker.stop();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  void worker.start();
}