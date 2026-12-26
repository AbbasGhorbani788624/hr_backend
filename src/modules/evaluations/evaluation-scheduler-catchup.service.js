import { processEvaluationPhaseSchedule } from "./evaluation-phase-scheduler.service.js";
import { withEvaluationSchedulerLock } from "./evaluation-scheduler-lock.service.js";
import { mapAssignment } from "./evaluation.serialization.js";

const defaultLog = (message, extra = {}) => {
  console.info(
    JSON.stringify({
      component: "evaluation-scheduler-catchup",
      message,
      ...extra,
    }),
  );
};

/**
 * Read-only hint: assignment may still need the unified phase scheduler (same rules as the worker tick).
 * Does not perform transitions — only decides whether to invoke processEvaluationPhaseSchedule.
 */
export const assignmentMayNeedScheduleCatchUp = (assignment, now = new Date()) => {
  if (!assignment || assignment.status !== "ACTIVE") {
    return false;
  }
  const cycle = assignment.cycle;
  if (!cycle || cycle.status !== "ACTIVE") {
    return false;
  }

  const nowMs = now.getTime();
  const currentPhaseRow = assignment.phases?.find(
    (p) => p.phase === assignment.currentPhase,
  );
  if (
    currentPhaseRow?.status === "UPCOMING" &&
    currentPhaseRow.opensAt &&
    new Date(currentPhaseRow.opensAt).getTime() <= nowMs
  ) {
    return true;
  }

  if (
    assignment.currentPhase === "INITIAL" &&
    cycle.initialEndsAt &&
    new Date(cycle.initialEndsAt).getTime() < nowMs
  ) {
    return true;
  }
  if (
    assignment.currentPhase === "DURING" &&
    cycle.duringEndsAt &&
    new Date(cycle.duringEndsAt).getTime() < nowMs
  ) {
    return true;
  }
  if (
    assignment.currentPhase === "FINAL" &&
    cycle.finalEndsAt &&
    new Date(cycle.finalEndsAt).getTime() < nowMs
  ) {
    return true;
  }

  return false;
};

export const companyAssignmentsNeedScheduleCatchUp = (
  assignmentRows,
  now = new Date(),
) =>
  assignmentRows.some((row) =>
    assignmentMayNeedScheduleCatchUp(mapAssignment(row), now),
  );

/**
 * Runs the same per-company schedule pipeline as the worker, under the advisory lock.
 */
export const runEvaluationScheduleCatchUpForCompany = async (
  prisma,
  {
    companyId,
    userId = null,
    now = new Date(),
    log = defaultLog,
    lockFn = withEvaluationSchedulerLock,
    processFn = processEvaluationPhaseSchedule,
  } = {},
) => {
  log("catchup_start", { companyId, asOf: now.toISOString() });

  const outcome = await lockFn(companyId, async () =>
    processFn(prisma, { companyId, userId, now }),
  );

  if (outcome.status === "skipped") {
    log("catchup_skipped_lock", { companyId, reason: outcome.reason });
  } else if (outcome.status === "failed") {
    log("catchup_failed", {
      companyId,
      error:
        outcome.error instanceof Error
          ? outcome.error.message
          : String(outcome.error ?? "unknown"),
    });
  } else {
    log("catchup_completed", { companyId });
  }

  return outcome;
};