import { createError } from "../../errors/error.js";
import { mapAssignment, mapCycle } from "./evaluation.serialization.js";
import { resolveSelfAssessmentDisplayStatus } from "./evaluation-self-assessment-display.js";
import {
  buildAssignmentPhaseTimeline,
  isPhasePastDeadlineButOpen,
  NEAR_DEADLINE_MS,
  resolveAssignmentFailedPhase,
  resolveCurrentPhaseRemainingMs,
} from "./evaluation-participation-phase-display.js";
import { applyEvaluationPhaseScheduleForCompany } from "./evaluation-phase-schedule-on-read.service.js";

const getActorEmployeeId = async (prisma, userId, companyId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: {
          employee: { select: { id: true, companyId: true } },
        },
      },
    },
  });
  const employee = user?.person?.employee ?? null;
  if (!employee || employee.companyId !== companyId) {
    return null;
  }
  return employee.id;
};

const resolveParticipationRole = (row, employeeId) => {
  if (row.evaluateeEmployeeId === employeeId) {
    return "EVALUATEE";
  }
  if (row.evaluatorEmployeeId === employeeId) {
    return "EVALUATOR";
  }
  return null;
};

const categorizeAssignment = (enriched) => {
  const { status, currentPhaseRemainingMs, phaseOverdue } = enriched;
  if (status === "CLOSED") {
    return "CLOSED";
  }
  if (status === "COMPLETED") {
    return "COMPLETED";
  }
  const cycleStatus = enriched.cycle?.status;
  if (cycleStatus === "DRAFT") {
    return "FUTURE";
  }
  if (
    status === "ACTIVE" &&
    currentPhaseRemainingMs != null &&
    currentPhaseRemainingMs <= NEAR_DEADLINE_MS
  ) {
    return "NEAR_DEADLINE";
  }
  if (status === "ACTIVE" && phaseOverdue) {
    return "PENDING_ACTION";
  }
  if (status === "ACTIVE" || status === "PENDING") {
    return "ACTIVE";
  }
  return "ACTIVE";
};

const buildSummary = (assignments) => {
  const summary = {
    active: 0,
    pendingAction: 0,
    completed: 0,
    closed: 0,
    nearDeadline: 0,
  };
  for (const item of assignments) {
    const bucket = categorizeAssignment(item);
    if (bucket === "CLOSED") {
      summary.closed += 1;
    } else if (bucket === "COMPLETED") {
      summary.completed += 1;
    } else if (bucket === "NEAR_DEADLINE") {
      summary.nearDeadline += 1;
      summary.active += 1;
    } else if (bucket === "PENDING_ACTION") {
      summary.pendingAction += 1;
      summary.active += 1;
    } else if (bucket === "ACTIVE") {
      summary.active += 1;
    }
  }
  return summary;
};

const resolveCycleContext = async (prisma, companyId) => {
  const activeCycleRow = await prisma.evaluationCycle.findFirst({
    where: { companyId, status: "ACTIVE" },
    orderBy: { cycleNumber: "desc" },
    include: { _count: { select: { assignments: true } } },
  });

  let nextCycleRow = null;
  if (activeCycleRow) {
    nextCycleRow = await prisma.evaluationCycle.findFirst({
      where: {
        companyId,
        status: "DRAFT",
        cycleNumber: { gt: activeCycleRow.cycleNumber },
      },
      orderBy: { cycleNumber: "asc" },
      include: { _count: { select: { assignments: true } } },
    });
  } else {
    nextCycleRow = await prisma.evaluationCycle.findFirst({
      where: { companyId, status: "DRAFT" },
      orderBy: { cycleNumber: "asc" },
      include: { _count: { select: { assignments: true } } },
    });
  }

  return {
    activeCycle: activeCycleRow ? mapCycle(activeCycleRow) : null,
    nextCycle: nextCycleRow ? mapCycle(nextCycleRow) : null,
  };
};

export const getParticipationWorkbench = async (
  prisma,
  { companyId, userId, now = new Date() },
) => {
  const employeeId = await getActorEmployeeId(prisma, userId, companyId);
  if (!employeeId) {
    throw createError("کارمند این شرکت یافت نشد", 403, "FORBIDDEN");
  }

  await applyEvaluationPhaseScheduleForCompany(prisma, { companyId, now });

  const rows = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: { not: "CANCELLED" },
      OR: [
        { evaluateeEmployeeId: employeeId },
        { evaluatorEmployeeId: employeeId },
      ],
    },
    include: {
      evaluatee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      evaluatorEmployee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      evaluatorExternal: {
        select: { id: true, displayName: true, email: true },
      },
      phases: { orderBy: { phase: "asc" } },
      cycle: true,
    },
    orderBy: [{ updatedAt: "desc" }],
  });

  const selfAssessmentRows = await prisma.evaluationSelfAssessment.findMany({
    where: {
      companyId,
      assignmentId: { in: rows.map((item) => item.id) },
    },
    select: {
      assignmentId: true,
      status: true,
      analysisOutput: true,
      analysisError: true,
    },
  });
  const selfAssessmentByAssignment = new Map(
    selfAssessmentRows.map((item) => [item.assignmentId, item]),
  );

  const assignments = rows.map((row) => {
    const mapped = mapAssignment(row);
    const participationRole = resolveParticipationRole(row, employeeId);
    const phaseTimeline = buildAssignmentPhaseTimeline(row, now);
    const failedPhase = resolveAssignmentFailedPhase(row);
    const enriched = {
      ...mapped,
      participationRole,
      phaseOverdue: isPhasePastDeadlineButOpen(row, now),
      currentPhaseRemainingMs: resolveCurrentPhaseRemainingMs(row, now),
      phaseTimeline,
      failedPhase,
      participationBucket: null,
      selfAssessmentDisplayStatus: resolveSelfAssessmentDisplayStatus(
        selfAssessmentByAssignment.get(row.id) ?? null,
      ),
    };
    enriched.participationBucket = categorizeAssignment(enriched);
    return enriched;
  });

  const cycleContext = await resolveCycleContext(prisma, companyId);
  const summary = buildSummary(assignments);

  const primaryEvaluateeAssignment =
    assignments.find(
      (item) =>
        item.participationRole === "EVALUATEE" &&
        item.cycle?.status === "ACTIVE",
    ) ?? null;

  return {
    generatedAt: now.toISOString(),
    employeeId,
    summary,
    cycleContext,
    primaryEvaluateeAssignment,
    assignments,
  };
};