import "dotenv/config";
import { fileURLToPath } from "node:url";
import path from "node:path";
import cron from "node-cron";
import { PrismaClient } from "@prisma/client";
import { runEvaluationSchedulerTick } from "../modules/evaluations/evaluation-scheduler-tick.service.js";

const workerLog = (message, extra = {}) => {
  console.info(
    JSON.stringify({
      component: "evaluation-scheduler-worker",
      message,
      ...extra,
    }),
  );
};

const workerLogError = (message, extra = {}) => {
  console.error(
    JSON.stringify({
      component: "evaluation-scheduler-worker",
      message,
      ...extra,
    }),
  );
};

/** Every minute (Asia/Tehran) — phase transitions follow cycle deadlines without hourly gaps. */
export const CRON_EXPRESSION = "* * * * *";
export const CRON_TIMEZONE = "Asia/Tehran";

export const createEvaluationSchedulerWorker = ({
  prisma,
  runTick = runEvaluationSchedulerTick,
  scheduleCron = cron.schedule,
  exitProcess = (code) => process.exit(code),
} = {}) => {
  let shuttingDown = false;
  let tickInFlight = null;
  let cronTask = null;

  const runScheduledTick = async (reason) => {
    if (shuttingDown) {
      workerLog("tick_skipped_shutting_down", { reason });
      return null;
    }
    if (tickInFlight) {
      workerLog("tick_skipped_in_flight", { reason });
      return null;
    }

    workerLog("tick_start", { reason });
    tickInFlight = (async () => {
      try {
        const summary = await runTick(prisma, {
          log: workerLog,
          logError: workerLogError,
        });
        workerLog("tick_end", {
          reason,
          activeCompanyCount: summary.activeCompanyCount,
        });
        return summary;
      } catch (error) {
        workerLogError("tick_failed", {
          reason,
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      } finally {
        tickInFlight = null;
      }
    })();

    return tickInFlight;
  };

  const start = async () => {
    workerLog("worker_start");
    workerLog("startup_catchup_start");
    await runScheduledTick("startup");
    cronTask = scheduleCron(
      CRON_EXPRESSION,
      () => {
        void runScheduledTick("cron");
      },
      { timezone: CRON_TIMEZONE },
    );
    workerLog("cron_registered", {
      expression: CRON_EXPRESSION,
      timezone: CRON_TIMEZONE,
    });
  };

  const shutdown = async (signal = "shutdown") => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    workerLog("shutdown_start", { signal });
    if (cronTask) {
      cronTask.stop();
      cronTask = null;
    }
    if (tickInFlight) {
      await tickInFlight;
    }
    await prisma.$disconnect();
    workerLog("shutdown_end", { signal });
    exitProcess(0);
  };

  return {
    start,
    shutdown,
    runScheduledTick,
    isShuttingDown: () => shuttingDown,
  };
};

const isExecutedAsMain = () => {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return path.resolve(entry) === fileURLToPath(import.meta.url);
};

if (isExecutedAsMain()) {
  const prisma = new PrismaClient();
  const worker = createEvaluationSchedulerWorker({ prisma });

  process.on("SIGINT", () => {
    void worker.shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void worker.shutdown("SIGTERM");
  });
  process.on("unhandledRejection", (reason) => {
    workerLogError("unhandled_rejection", {
      error: reason instanceof Error ? reason.message : String(reason),
    });
  });
  process.on("uncaughtException", (error) => {
    workerLogError("uncaught_exception", {
      error: error instanceof Error ? error.message : String(error),
    });
  });

  void worker.start().catch(async (error) => {
    workerLogError("worker_start_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    await prisma.$disconnect().catch(() => {});
    process.exit(1);
  });
}
