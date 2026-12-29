import { processEvaluationPhaseSchedule } from "./evaluation-phase-scheduler.service.js";
import { withEvaluationSchedulerLock } from "./evaluation-scheduler-lock.service.js";

const defaultLog = (message, extra = {}) => {
  console.info(
    JSON.stringify({
      component: "evaluation-scheduler",
      message,
      ...extra,
    }),
  );
};

const defaultLogError = (message, extra = {}) => {
  console.error(
    JSON.stringify({
      component: "evaluation-scheduler",
      message,
      ...extra,
    }),
  );
};

/**
 * Processes every active company once, independently, with per-company locks.
 */
export const runEvaluationSchedulerTick = async (
  prisma,
  {
    now = new Date(),
    log = defaultLog,
    logError = defaultLogError,
    lockFn = withEvaluationSchedulerLock,
    processFn = processEvaluationPhaseSchedule,
  } = {},
) => {
  const companies = await prisma.company.findMany({
    where: { isActive: true },
    select: { id: true },
  });

  log("tick_companies_loaded", { activeCompanyCount: companies.length });

  const outcomes = [];

  const tickStartedAt = Date.now();

  for (const company of companies) {
    const companyStartedAt = Date.now();
    log("company_start", { companyId: company.id });
    try {
      const outcome = await lockFn(company.id, async () =>
        processFn(prisma, {
          companyId: company.id,
          userId: null,
          now,
        }),
      );

      if (outcome.status === "skipped") {
        log("company_skipped_lock_held", { companyId: company.id });
      } else if (outcome.status === "failed") {
        logError("company_failed", {
          companyId: company.id,
          durationMs: Date.now() - companyStartedAt,
          error:
            outcome.error instanceof Error
              ? outcome.error.message
              : String(outcome.error ?? "unknown"),
        });
      } else {
        const schedule = outcome.result ?? {};
        log("company_completed", {
          companyId: company.id,
          durationMs: Date.now() - companyStartedAt,
          scheduleDurationMs: schedule.durationMs,
          deadlineReminders: schedule.deadlineReminders,
          adminGoalsApprovalReminders: schedule.adminGoalsApprovalReminders,
        });
      }
      outcomes.push({ companyId: company.id, ...outcome });
    } catch (error) {
      logError("company_unhandled_error", {
        companyId: company.id,
        error: error instanceof Error ? error.message : String(error),
      });
      outcomes.push({ companyId: company.id, status: "failed", error });
    }
  }

  return {
    asOf: now.toISOString(),
    durationMs: Date.now() - tickStartedAt,
    activeCompanyCount: companies.length,
    outcomes,
  };
};
