import { assignmentHasAiGoalRevision } from "./evaluation-goal.helpers.js";

const emptyGoalCounts = () => ({});

export const loadParticipationCartableEnrichmentByAssignmentId = async (
  prisma,
  { companyId, assignmentIds },
) => {
  if (!assignmentIds.length) {
    return {
      goalCountsByAssignmentId: new Map(),
      hasAiByAssignmentId: new Map(),
      finalFormStatusByAssignmentId: new Map(),
      resultByAssignmentId: new Map(),
      developmentPlanByAssignmentId: new Map(),
    };
  }

  const goalGroupRows = await prisma.evaluationGoal.groupBy({
    by: ["assignmentId", "status"],
    where: { companyId, assignmentId: { in: assignmentIds } },
    _count: { _all: true },
  });

  const goalCountsByAssignmentId = new Map();
  for (const row of goalGroupRows) {
    const bucket = goalCountsByAssignmentId.get(row.assignmentId) ?? emptyGoalCounts();
    bucket[row.status] = row._count._all;
    goalCountsByAssignmentId.set(row.assignmentId, bucket);
  }

  const aiGoalRows = await prisma.evaluationGoal.findMany({
    where: {
      companyId,
      assignmentId: { in: assignmentIds },
      revisions: { some: { source: "AI_SUGGESTION", companyId } },
    },
    select: { assignmentId: true },
    distinct: ["assignmentId"],
  });
  const hasAiByAssignmentId = new Map(
    aiGoalRows.map((row) => [row.assignmentId, true]),
  );

  const finalForms = await prisma.evaluationFormResponse.findMany({
    where: { companyId, assignmentId: { in: assignmentIds } },
    select: { assignmentId: true, status: true },
  });
  const finalFormStatusByAssignmentId = new Map(
    finalForms.map((row) => [row.assignmentId, row.status]),
  );

  const results = await prisma.evaluationResult.findMany({
    where: { companyId, assignmentId: { in: assignmentIds } },
    select: {
      assignmentId: true,
      status: true,
      publishedAt: true,
    },
  });
  const resultByAssignmentId = new Map(
    results.map((row) => [row.assignmentId, row]),
  );

  const developmentPlans = await prisma.evaluationDevelopmentPlan.findMany({
    where: { companyId, assignmentId: { in: assignmentIds } },
    select: {
      assignmentId: true,
      status: true,
      actionsRequestedAt: true,
      actions: { select: { progressPercent: true } },
    },
  });
  const developmentPlanByAssignmentId = new Map(
    developmentPlans.map((row) => {
      const actions = row.actions ?? [];
      const hasOpenProgress =
        actions.length > 0 &&
        actions.some((action) => (action.progressPercent ?? 0) < 100);
      const actionsRequested =
        Boolean(row.actionsRequestedAt) ||
        row.status === "GENERATING_ACTIONS" ||
        row.status === "ACTIONS_DRAFT" ||
        row.status === "LOCKED";
      return [
        row.assignmentId,
        {
          status: row.status,
          hasOpenProgress,
          actionsRequested,
        },
      ];
    }),
  );

  return {
    goalCountsByAssignmentId,
    hasAiByAssignmentId,
    finalFormStatusByAssignmentId,
    resultByAssignmentId,
    developmentPlanByAssignmentId,
  };
};

/**
 * Cartable-safe fields per assignment (no result body, no form responses).
 * @param {"EVALUATEE"|"EVALUATOR"|null} participationRole
 */
export const mapParticipationCartableFields = (
  assignmentId,
  participationRole,
  enrichment,
) => {
  const goalCounts =
    enrichment.goalCountsByAssignmentId.get(assignmentId) ?? emptyGoalCounts();
  const hasAiSuggestion = Boolean(
    enrichment.hasAiByAssignmentId.get(assignmentId),
  );
  const rawFormStatus =
    enrichment.finalFormStatusByAssignmentId.get(assignmentId) ?? null;
  const finalFormStatus =
    rawFormStatus === "SUBMITTED" || rawFormStatus === "DRAFT"
      ? rawFormStatus
      : null;

  const resultRow = enrichment.resultByAssignmentId.get(assignmentId) ?? null;
  let resultPublishedAt = null;
  let resultStatus = null;
  if (resultRow) {
    resultStatus = resultRow.status ?? null;
    if (
      participationRole === "EVALUATEE" &&
      resultRow.status === "PUBLISHED" &&
      resultRow.publishedAt
    ) {
      resultPublishedAt = resultRow.publishedAt.toISOString?.() ?? resultRow.publishedAt;
    }
  }

  const developmentPlan =
    enrichment.developmentPlanByAssignmentId.get(assignmentId) ?? null;

  return {
    goalCounts,
    hasAiSuggestion,
    finalFormStatus,
    resultPublishedAt,
    resultStatus,
    developmentPlanStatus: developmentPlan?.status ?? null,
    developmentPlanHasOpenProgress: Boolean(developmentPlan?.hasOpenProgress),
    developmentPlanActionsRequested: Boolean(developmentPlan?.actionsRequested),
  };
};

/** Batch hasAi for a single assignment fallback (unused in workbench bulk path). */
export const resolveHasAiSuggestion = assignmentHasAiGoalRevision;