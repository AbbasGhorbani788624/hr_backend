import { createError } from "../../errors/error.js";
import {
  buildCycleOperationalSummary,
  countAwaitingPublishForAssignmentIds,
  rollupAssignmentsForOperational,
} from "./evaluation-cycle-operational-summary.service.js";
import { resolveAssignmentFailedPhase } from "./evaluation-participation-phase-display.js";

export const getCycleAssignmentOverview = async (
  prisma,
  { companyId, cycleId },
) => {
  const cycle = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
    select: {
      id: true,
      name: true,
      cycleNumber: true,
      status: true,
      initialEndsAt: true,
      duringEndsAt: true,
      finalEndsAt: true,
    },
  });
  if (!cycle) {
    throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }

  const assignments = await prisma.evaluationAssignment.findMany({
    where: { companyId, cycleId },
    select: {
      id: true,
      status: true,
      currentPhase: true,
      closeReason: true,
      closeReasonDetail: true,
      closedAt: true,
      evaluateeEmployeeId: true,
      evaluatee: {
        select: {
          person: { select: { firstName: true, lastName: true } },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const stoppedByPhase = { INITIAL: 0, DURING: 0, FINAL: 0, UNKNOWN: 0 };
  const closedAssignments = [];

  let active = 0;
  let completed = 0;
  let closed = 0;
  let incomplete = 0;

  for (const row of assignments) {
    if (row.status === "ACTIVE" || row.status === "PENDING") {
      active += 1;
    } else if (row.status === "COMPLETED") {
      completed += 1;
    } else if (row.status === "CLOSED") {
      closed += 1;
      const failed = resolveAssignmentFailedPhase(row) ?? "UNKNOWN";
      if (failed in stoppedByPhase) {
        stoppedByPhase[failed] += 1;
      } else {
        stoppedByPhase.UNKNOWN += 1;
      }
      incomplete += 1;
      closedAssignments.push({
        assignmentId: row.id,
        evaluateeName:
          `${row.evaluatee?.person?.firstName ?? ""} ${row.evaluatee?.person?.lastName ?? ""}`.trim() ||
          null,
        failedPhase: failed === "UNKNOWN" ? null : failed,
        closeReason: row.closeReason,
        closeReasonDetail: row.closeReasonDetail,
        closedAt: row.closedAt,
        currentPhase: row.currentPhase,
      });
    }
  }

  const topStoppedPhase = Object.entries(stoppedByPhase)
    .filter(([phase, count]) => phase !== "UNKNOWN" && count > 0)
    .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const rollup = rollupAssignmentsForOperational(assignments);
  const awaitingPublishCount = await countAwaitingPublishForAssignmentIds(
    prisma,
    { companyId, assignmentIds: rollup.activeFinalAssignmentIds },
  );
  const now = new Date();
  const operational = buildCycleOperationalSummary({
    cycle,
    rollup,
    awaitingPublishCount,
    now,
  });

  return {
    cycle,
    totals: {
      active,
      completed,
      closed,
      incomplete,
      assignmentCount: assignments.length,
    },
    operational,
    stoppedByPhase,
    topStoppedPhase,
    closedAssignments,
  };
};