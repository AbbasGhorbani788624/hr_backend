import { HORIZON_LABELS_FA } from "./evaluation-development-plan.horizon.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { normalizeDevelopmentPlanContent } from "./evaluation-development-plan-content.js";

export const isDevelopmentPlanActionsPhaseRequested = (plan) =>
  Boolean(plan?.actionsRequestedAt) ||
  plan?.status === "GENERATING_ACTIONS" ||
  plan?.status === "ACTIONS_DRAFT" ||
  plan?.status === "LOCKED";

const mapAction = (row) => ({
  id: row.id,
  planId: row.planId,
  sortOrder: row.sortOrder,
  title: row.title,
  description: row.description,
  prerequisiteActionId: row.prerequisiteActionId ?? null,
  startDate: toDateOnly(row.startDate),
  endDate: toDateOnly(row.endDate),
  progressPercent: row.progressPercent,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export const mapDevelopmentPlan = (plan, { actions = [], assignmentMeta = null } = {}) => ({
  id: plan.id,
  assignmentId: plan.assignmentId,
  status: plan.status,
  planContent: normalizeDevelopmentPlanContent(plan.planContent),
  narrativeError: plan.narrativeError ?? null,
  actionsRequestedAt: plan.actionsRequestedAt
    ? plan.actionsRequestedAt.toISOString()
    : null,
  actionsRequested: isDevelopmentPlanActionsPhaseRequested(plan),
  actionContextNotes: plan.actionContextNotes ?? null,
  horizon: plan.horizon ?? null,
  horizonLabelFa: plan.horizon ? HORIZON_LABELS_FA[plan.horizon] ?? null : null,
  actionsError: plan.actionsError ?? null,
  lockedAt: plan.lockedAt ? plan.lockedAt.toISOString() : null,
  lockedByUserId: plan.lockedByUserId ?? null,
  createdAt: plan.createdAt.toISOString(),
  updatedAt: plan.updatedAt.toISOString(),
  actions: actions.map(mapAction),
  assignment: assignmentMeta,
});

export const mapDevelopmentPlanActionCatalogItem = (actionRow, planRow) => {
  const assignment = planRow?.assignment;
  const cycle = assignment?.cycle;
  const evaluator = assignment?.evaluatorEmployee?.person;
  return {
    actionId: actionRow.id,
    assignmentId: planRow.assignmentId,
    planId: planRow.id,
    planStatus: planRow.status,
    cycleId: cycle?.id ?? null,
    cycleTitle: cycle?.name ?? "دوره مدیریت عملکرد",
    evaluatorName: evaluator
      ? `${evaluator.firstName ?? ""} ${evaluator.lastName ?? ""}`.trim()
      : "—",
    sortOrder: actionRow.sortOrder,
    title: actionRow.title,
    startDate: toDateOnly(actionRow.startDate),
    endDate: toDateOnly(actionRow.endDate),
    progressPercent: actionRow.progressPercent ?? 0,
    updatedAt: actionRow.updatedAt.toISOString(),
  };
};

export const mapDevelopmentPlanSummary = (row) => {
  const assignment = row.assignment;
  const cycle = assignment?.cycle;
  const evaluator = assignment?.evaluatorEmployee?.person;
  const evaluatee = assignment?.evaluatee?.person;
  const actions = row.actions ?? [];
  const starts = actions.map((a) => a.startDate).filter(Boolean);
  const ends = actions.map((a) => a.endDate).filter(Boolean);
  const progressValues = actions.map((a) => a.progressPercent ?? 0);
  const avgProgress =
    progressValues.length > 0
      ? Math.round(
          progressValues.reduce((sum, value) => sum + value, 0) /
            progressValues.length,
        )
      : 0;

  return {
    planId: row.id,
    assignmentId: row.assignmentId,
    status: row.status,
    cycleId: cycle?.id ?? assignment?.cycleId ?? null,
    cycleTitle: cycle?.name ?? "دوره مدیریت عملکرد",
    evaluatorName:
      evaluator
        ? `${evaluator.firstName ?? ""} ${evaluator.lastName ?? ""}`.trim()
        : "—",
    evaluateeName:
      evaluatee
        ? `${evaluatee.firstName ?? ""} ${evaluatee.lastName ?? ""}`.trim()
        : "—",
    planStartDate:
      starts.length > 0
        ? toDateOnly(
            starts.reduce((min, d) => (d < min ? d : min), starts[0]),
          )
        : null,
    planEndDate:
      ends.length > 0
        ? toDateOnly(ends.reduce((max, d) => (d > max ? d : max), ends[0]))
        : null,
    actionCount: actions.length,
    averageProgressPercent: avgProgress,
    resultPublishedAt: assignment?.evaluationResult?.publishedAt
      ? assignment.evaluationResult.publishedAt.toISOString()
      : null,
  };
};