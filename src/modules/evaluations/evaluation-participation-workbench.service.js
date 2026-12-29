import { createError } from "../../errors/error.js";
import { mapAssignment, mapCycle } from "./evaluation.serialization.js";
import { resolveSelfAssessmentDisplayStatus } from "./evaluation-self-assessment-display.js";
import {
  buildAssignmentPhaseTimeline,
  isPhasePastDeadlineButOpen,
  resolveAssignmentFailedPhase,
  resolveCurrentPhaseRemainingMs,
} from "./evaluation-participation-phase-display.js";
import {
  loadParticipationCartableEnrichmentByAssignmentId,
  mapParticipationCartableFields,
} from "./evaluation-participation-cartable-enrichment.js";
import {
  companyAssignmentsNeedScheduleCatchUp,
  runEvaluationScheduleCatchUpForCompany,
} from "./evaluation-scheduler-catchup.service.js";
import { sortParticipationAssignmentsNewestFirst } from "./evaluation-participation-cartable-sort.js";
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
  const { status } = enriched;
  if (status === "CLOSED") {
    return "CLOSED";
  }
  if (status === "COMPLETED") {
    return "COMPLETED";
  }
  return "ACTIVE";
};

const buildSummary = (assignments) => {
  const summary = {
    active: 0,
    completed: 0,
    closed: 0,
  };
  for (const item of assignments) {
    const bucket = categorizeAssignment(item);
    if (bucket === "CLOSED") {
      summary.closed += 1;
    } else if (bucket === "COMPLETED") {
      summary.completed += 1;
    } else {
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

const loadWorkbenchAssignmentRows = (prisma, { companyId, employeeId }) =>
  prisma.evaluationAssignment.findMany({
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
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });

export const getParticipationWorkbench = async (
  prisma,
  {
    companyId,
    userId,
    now = new Date(),
    runScheduleCatchUp = runEvaluationScheduleCatchUpForCompany,
  },
) => {
  const employeeId = await getActorEmployeeId(prisma, userId, companyId);
  if (!employeeId) {
    throw createError("کارمند این شرکت یافت نشد", 403, "FORBIDDEN");
  }

  let rows = await loadWorkbenchAssignmentRows(prisma, { companyId, employeeId });

  if (companyAssignmentsNeedScheduleCatchUp(rows, now)) {
    await runScheduleCatchUp(prisma, { companyId, userId: null, now });
    rows = await loadWorkbenchAssignmentRows(prisma, { companyId, employeeId });
  }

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

  const assignmentIds = rows.map((item) => item.id);
  const cartableEnrichment = await loadParticipationCartableEnrichmentByAssignmentId(
    prisma,
    { companyId, assignmentIds },
  );

  const assignments = rows.map((row) => {
    const mapped = mapAssignment(row);
    const participationRole = resolveParticipationRole(row, employeeId);
    const phaseTimeline = buildAssignmentPhaseTimeline(row, now);
    const failedPhase = resolveAssignmentFailedPhase(row);
    const cartable = mapParticipationCartableFields(
      row.id,
      participationRole,
      cartableEnrichment,
    );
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
      goalCounts: cartable.goalCounts,
      hasAiSuggestion: cartable.hasAiSuggestion,
      finalFormStatus: cartable.finalFormStatus,
      resultPublishedAt: cartable.resultPublishedAt,
      resultStatus: cartable.resultStatus,
      developmentPlanStatus: cartable.developmentPlanStatus,
      developmentPlanHasOpenProgress: cartable.developmentPlanHasOpenProgress,
      developmentPlanActionsRequested: cartable.developmentPlanActionsRequested,
    };
    enriched.participationBucket = categorizeAssignment(enriched);
    return enriched;
  });

  const sortedAssignments = sortParticipationAssignmentsNewestFirst(assignments);

  const cycleContext = await resolveCycleContext(prisma, companyId);
  const summary = buildSummary(sortedAssignments);

  const primaryEvaluateeAssignment =
    sortedAssignments.find(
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
    assignments: sortedAssignments,
  };
};