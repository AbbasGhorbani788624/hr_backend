import { processInitialPhaseExpirations } from "./evaluation-initial-expiry.service.js";
import { processDuringPhaseExpirations } from "./evaluation-during-expiry.service.js";
import { processFinalPhaseExpirations } from "./evaluation-final-expiry.service.js";
import { processEvaluationPhaseOpens } from "./evaluation-phase-opens.service.js";
import { completeResolvedEvaluationCyclesForCompany } from "./evaluation-cycle-completion.service.js";
import { processEvaluationDeadlineReminders } from "./evaluation-deadline-reminder.service.js";
import { processAdminGoalsApprovalReminders } from "./evaluation-admin-goals-approval-reminder.service.js";

/**
 * Single cron entry-point per company: open due phases, then apply expirations (no auto-extension).
 */
export const processEvaluationPhaseSchedule = async (
  prisma,
  {
    companyId,
    userId = null,
    now = new Date(),
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const startedAt = Date.now();
  const phaseOpens = await processEvaluationPhaseOpens(prisma, {
    companyId,
    userId,
    now,
  });

  const initialExpired = await processInitialPhaseExpirations(prisma, {
    companyId,
    userId,
    now,
  });

  const duringExpired = await processDuringPhaseExpirations(prisma, {
    companyId,
    userId,
    now,
    env,
    fetchImpl,
  });

  const finalExpired = await processFinalPhaseExpirations(prisma, {
    companyId,
    userId,
    now,
  });
  const deadlineReminders = await processEvaluationDeadlineReminders(prisma, {
    companyId,
    now,
  });
  const adminGoalsApprovalReminders = await processAdminGoalsApprovalReminders(
    prisma,
    { companyId, now },
  );
  const completedCyclesCount = await completeResolvedEvaluationCyclesForCompany(
    prisma,
    { companyId, completedAt: now },
  );

  return {
    asOf: now.toISOString(),
    durationMs: Date.now() - startedAt,
    phaseOpens,
    initialExpired,
    duringExpired,
    finalExpired,
    deadlineReminders,
    adminGoalsApprovalReminders,
    completedCyclesCount,
  };
};