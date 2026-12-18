import { processEvaluationPhaseSchedule } from "./evaluation-phase-scheduler.service.js";

/**
 * Applies due phase opens/expirations for a company (same logic as cron).
 * Invoked on participation/assignment reads so employee UI reflects closed/advanced state
 * without requiring a separate admin cron run in every environment.
 */
export const applyEvaluationPhaseScheduleForCompany = async (
  prisma,
  { companyId, now = new Date() },
) => {
  await processEvaluationPhaseSchedule(prisma, {
    companyId,
    userId: null,
    now,
  });
};