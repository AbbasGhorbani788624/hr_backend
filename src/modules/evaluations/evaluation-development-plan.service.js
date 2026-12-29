import { createError } from "../../errors/error.js";
import { loadAssignmentForParticipation } from "./evaluation-participation.authorization.js";
import {
  assertCanMutateDevelopmentPlanAsEvaluatee,
  assertCanReadDevelopmentPlan,
} from "./evaluation-development-plan.authorization.js";
import {
  generateDevelopmentPlanActions,
  generateDevelopmentPlanNarrative,
  resolveActionDateRange,
} from "./evaluation-development-plan-ai.service.js";
import {
  isDevelopmentPlanActionsPhaseRequested,
  mapDevelopmentPlan,
  mapDevelopmentPlanActionCatalogItem,
  mapDevelopmentPlanSummary,
} from "./evaluation-development-plan.serialization.js";
import {
  isDevelopmentPlanContentRenderable,
  normalizeDevelopmentPlanContent,
} from "./evaluation-development-plan-content.js";
import { HORIZON_DAY_BOUNDS } from "./evaluation-development-plan.horizon.js";
import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { scheduleDevelopmentPlanNarrativeAfterRequest } from "./evaluation-development-plan-schedule.service.js";
import { backgroundLogger } from "../../logging/background-logger.js";
import {
  logDevelopmentPlanOperationFailure,
  userFacingDevelopmentPlanErrorMessage,
} from "./evaluation-development-plan-failure.js";

const planInclude = {
  actions: { orderBy: { sortOrder: "asc" } },
};

const assignmentMetaInclude = {
  cycle: { select: { id: true, name: true } },
  evaluatorEmployee: {
    select: {
      id: true,
      person: { select: { firstName: true, lastName: true } },
    },
  },
  evaluatee: {
    select: {
      id: true,
      person: { select: { firstName: true, lastName: true } },
    },
  },
  evaluationResult: { select: { status: true, publishedAt: true } },
};

const assertPublishedResultExists = async (prisma, { companyId, assignmentId }) => {
  const result = await prisma.evaluationResult.findFirst({
    where: { companyId, assignmentId, status: "PUBLISHED" },
    select: { publishedSnapshot: true, publishedAt: true },
  });
  if (!result?.publishedSnapshot) {
    throw createError(
      "تحلیل نهایی هنوز منتشر نشده است",
      409,
      "EVALUATION_RESULT_NOT_PUBLISHED",
    );
  }
  return result;
};

const loadPlanForAssignment = async (prisma, { companyId, assignmentId }) =>
  prisma.evaluationDevelopmentPlan.findFirst({
    where: { companyId, assignmentId },
    include: planInclude,
  });

export const ensureDevelopmentPlanRow = async (
  prisma,
  { companyId, assignmentId },
) => {
  const existing = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  if (existing) {
    return existing;
  }
  return prisma.evaluationDevelopmentPlan.create({
    data: {
      companyId,
      assignmentId,
      status: "GENERATING_NARRATIVE",
    },
    include: planInclude,
  });
};

export const runNarrativeGenerationForAssignment = async (
  prisma,
  { companyId, assignmentId, userId, env, fetchImpl },
) => {
  const result = await assertPublishedResultExists(prisma, {
    companyId,
    assignmentId,
  });

  const plan = await ensureDevelopmentPlanRow(prisma, { companyId, assignmentId });
  if (plan.status === "LOCKED" || plan.status === "ACTIONS_DRAFT") {
    return plan;
  }

  await prisma.evaluationDevelopmentPlan.update({
    where: { id: plan.id },
    data: {
      status: "GENERATING_NARRATIVE",
      narrativeError: null,
    },
  });

  try {
    const narrative = await generateDevelopmentPlanNarrative(prisma, {
      companyId,
      assignmentId,
      userId,
      publishedSnapshot: result.publishedSnapshot,
      env,
      fetchImpl,
    });

    if (narrative.inProgress && !narrative.output) {
      return loadPlanForAssignment(prisma, { companyId, assignmentId });
    }

    if (!narrative.output) {
      return prisma.evaluationDevelopmentPlan.update({
        where: { id: plan.id },
        data: {
          status: "FAILED",
          planContent: null,
          narrativeError: "خروجی پیش‌نویس برنامه از هوش مصنوعی دریافت نشد",
        },
        include: planInclude,
      });
    }

    const normalized = normalizeDevelopmentPlanContent(narrative.output);
    if (!normalized) {
      return prisma.evaluationDevelopmentPlan.update({
        where: { id: plan.id },
        data: {
          status: "FAILED",
          planContent: null,
          narrativeAiRunId: narrative.aiRun?.id ?? null,
          narrativeError: "محتوای پیش‌نویس برنامه معتبر نبود؛ دوباره درخواست دهید",
        },
        include: planInclude,
      });
    }

    return prisma.evaluationDevelopmentPlan.update({
      where: { id: plan.id },
      data: {
        status: "NARRATIVE_READY",
        planContent: normalized,
        narrativeAiRunId: narrative.aiRun?.id ?? null,
        narrativeError: null,
        actionsRequestedAt: null,
      },
      include: planInclude,
    });
  } catch (error) {
    logDevelopmentPlanOperationFailure(
      backgroundLogger,
      {
        operation: "development_plan_narrative_generation",
        companyId,
        assignmentId,
        planId: plan.id,
        userId,
      },
      error,
    );
    await prisma.evaluationDevelopmentPlan.update({
      where: { id: plan.id },
      data: {
        status: "FAILED",
        narrativeError: userFacingDevelopmentPlanErrorMessage(error, "narrative"),
      },
    });
    throw error;
  }
};

const loadDevelopmentPlanAssignmentMeta = async (
  prisma,
  { companyId, assignmentId },
) => {
  const assignmentMeta = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    select: assignmentMetaInclude,
  });
  if (!assignmentMeta) {
    return null;
  }
  return {
    cycleId: assignmentMeta.cycle?.id,
    cycleTitle: assignmentMeta.cycle?.name,
    evaluatorName: assignmentMeta.evaluatorEmployee?.person
      ? `${assignmentMeta.evaluatorEmployee.person.firstName} ${assignmentMeta.evaluatorEmployee.person.lastName}`.trim()
      : null,
  };
};

const mapPlanResponse = (plan, assignmentId, assignmentMeta, access) => {
  if (!plan) {
    return {
      id: null,
      assignmentId,
      status: "NOT_REQUESTED",
      planContent: null,
      narrativeError: null,
      actionContextNotes: null,
      horizon: null,
      horizonLabelFa: null,
      actionsError: null,
      lockedAt: null,
      lockedByUserId: null,
      actionsRequestedAt: null,
      actionsRequested: false,
      createdAt: null,
      updatedAt: null,
      actions: [],
      assignment: assignmentMeta
        ? {
            cycleId: assignmentMeta.cycleId,
            cycleTitle: assignmentMeta.cycleTitle,
            evaluatorName: assignmentMeta.evaluatorName,
          }
        : null,
      viewerRole: access.role,
      canWrite: Boolean(access.canWrite),
    };
  }

  const mapped = mapDevelopmentPlan(plan, {
    actions: plan.actions ?? [],
    assignmentMeta,
  });
  return {
    ...mapped,
    viewerRole: access.role,
    canWrite: Boolean(access.canWrite),
  };
};

export const requestDevelopmentPlanForAssignment = async (
  prisma,
  { companyId, assignmentId, userId, env, fetchImpl },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await prisma.$transaction(async (tx) => {
    await assertCanMutateDevelopmentPlanAsEvaluatee(
      tx,
      userId,
      companyId,
      assignment,
    );
  });
  await assertPublishedResultExists(prisma, { companyId, assignmentId });

  const existing = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  if (existing) {
    const narrativeRenderable = isDevelopmentPlanContentRenderable(
      existing.planContent,
    );
    if (
      existing.status === "GENERATING_NARRATIVE" ||
      (existing.status === "NARRATIVE_READY" && narrativeRenderable) ||
      existing.status === "GENERATING_ACTIONS" ||
      existing.status === "ACTIONS_DRAFT" ||
      existing.status === "LOCKED"
    ) {
      const access = await prisma.$transaction(async (tx) =>
        assertCanReadDevelopmentPlan(tx, userId, companyId, assignment),
      );
      const assignmentMeta = await loadDevelopmentPlanAssignmentMeta(prisma, {
        companyId,
        assignmentId,
      });
      return mapPlanResponse(existing, assignmentId, assignmentMeta, access);
    }
    if (
      existing.status === "FAILED" ||
      (existing.status === "NARRATIVE_READY" && !narrativeRenderable)
    ) {
      await prisma.evaluationDevelopmentPlan.update({
        where: { id: existing.id },
        data: {
          status: "GENERATING_NARRATIVE",
          narrativeError: null,
        },
      });
      scheduleDevelopmentPlanNarrativeAfterRequest(prisma, {
        companyId,
        assignmentId,
        userId,
        env,
        fetchImpl,
      });
      const refreshed = await loadPlanForAssignment(prisma, {
        companyId,
        assignmentId,
      });
      const access = await prisma.$transaction(async (tx) =>
        assertCanReadDevelopmentPlan(tx, userId, companyId, assignment),
      );
      const assignmentMeta = await loadDevelopmentPlanAssignmentMeta(prisma, {
        companyId,
        assignmentId,
      });
      return mapPlanResponse(refreshed, assignmentId, assignmentMeta, access);
    }
  }

  const created = await prisma.evaluationDevelopmentPlan.create({
    data: {
      companyId,
      assignmentId,
      status: "GENERATING_NARRATIVE",
    },
    include: planInclude,
  });

  scheduleDevelopmentPlanNarrativeAfterRequest(prisma, {
    companyId,
    assignmentId,
    userId,
    env,
    fetchImpl,
  });

  const access = await prisma.$transaction(async (tx) =>
    assertCanReadDevelopmentPlan(tx, userId, companyId, assignment),
  );
  const assignmentMeta = await loadDevelopmentPlanAssignmentMeta(prisma, {
    companyId,
    assignmentId,
  });
  return mapPlanResponse(created, assignmentId, assignmentMeta, access);
};

export const getDevelopmentPlanForAssignment = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  const access = await prisma.$transaction(async (tx) =>
    assertCanReadDevelopmentPlan(tx, userId, companyId, assignment),
  );
  await assertPublishedResultExists(prisma, { companyId, assignmentId });

  const plan = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  const assignmentMeta = await loadDevelopmentPlanAssignmentMeta(prisma, {
    companyId,
    assignmentId,
  });

  return mapPlanResponse(plan, assignmentId, assignmentMeta, access);
};

export const requestDevelopmentPlanActionsForAssignment = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await prisma.$transaction(async (tx) => {
    await assertCanMutateDevelopmentPlanAsEvaluatee(
      tx,
      userId,
      companyId,
      assignment,
    );
  });

  const plan = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  if (!plan) {
    throw createError("برنامه توسعه یافت نشد", 404, "DEVELOPMENT_PLAN_NOT_FOUND");
  }
  if (plan.status !== "NARRATIVE_READY") {
    throw createError(
      "ابتدا پیش‌نویس برنامه باید آماده شود",
      409,
      "DEVELOPMENT_PLAN_NOT_READY",
    );
  }
  if (!isDevelopmentPlanContentRenderable(plan.planContent)) {
    throw createError(
      "پیش‌نویس برنامه هنوز قابل نمایش نیست؛ دوباره درخواست برنامه دهید",
      409,
      "DEVELOPMENT_PLAN_CONTENT_MISSING",
    );
  }
  if (isDevelopmentPlanActionsPhaseRequested(plan)) {
    const access = await prisma.$transaction(async (tx) =>
      assertCanReadDevelopmentPlan(tx, userId, companyId, assignment),
    );
    const assignmentMeta = await loadDevelopmentPlanAssignmentMeta(prisma, {
      companyId,
      assignmentId,
    });
    return mapPlanResponse(plan, assignmentId, assignmentMeta, access);
  }

  const updated = await prisma.evaluationDevelopmentPlan.update({
    where: { id: plan.id },
    data: { actionsRequestedAt: new Date() },
    include: planInclude,
  });

  const access = await prisma.$transaction(async (tx) =>
    assertCanReadDevelopmentPlan(tx, userId, companyId, assignment),
  );
  const assignmentMeta = await loadDevelopmentPlanAssignmentMeta(prisma, {
    companyId,
    assignmentId,
  });
  return mapPlanResponse(updated, assignmentId, assignmentMeta, access);
};

const validateHorizon = (horizon) => {
  if (!horizon || !HORIZON_DAY_BOUNDS[horizon]) {
    throw createError("بازه زمانی انتخاب نشده است", 422, "INVALID_HORIZON");
  }
};

const validateActionGraph = (actionRows) => {
  const idBySort = new Map(actionRows.map((row) => [row.sortOrder, row.id]));
  for (const row of actionRows) {
    if (row.prerequisiteSortOrder == null) {
      continue;
    }
    if (row.prerequisiteSortOrder >= row.sortOrder) {
      throw createError("ترتیب پیش‌نیاز نامعتبر است", 422, "INVALID_PREREQUISITE");
    }
    if (!idBySort.has(row.prerequisiteSortOrder)) {
      throw createError("پیش‌نیاز یافت نشد", 422, "INVALID_PREREQUISITE");
    }
  }
};

export const generateActionsForDevelopmentPlan = async (
  prisma,
  { companyId, assignmentId, userId, contextNotes, horizon, env, fetchImpl },
) => {
  validateHorizon(horizon);
  const notes = typeof contextNotes === "string" ? contextNotes.trim() : "";

  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await prisma.$transaction(async (tx) => {
    await assertCanMutateDevelopmentPlanAsEvaluatee(tx, userId, companyId, assignment);
  });

  const plan = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  if (!plan) {
    throw createError("برنامه توسعه یافت نشد", 404, "DEVELOPMENT_PLAN_NOT_FOUND");
  }
  if (plan.status !== "NARRATIVE_READY") {
    throw createError(
      "ابتدا برنامه توسعه فردی باید آماده شود",
      409,
      "DEVELOPMENT_PLAN_NOT_READY",
    );
  }
  if (!isDevelopmentPlanContentRenderable(plan.planContent)) {
    throw createError("متن برنامه توسعه موجود نیست", 409, "DEVELOPMENT_PLAN_CONTENT_MISSING");
  }
  await prisma.evaluationDevelopmentPlan.update({
    where: { id: plan.id },
    data: {
      status: "GENERATING_ACTIONS",
      actionContextNotes: notes || null,
      horizon,
      actionsError: null,
      actionsRequestedAt: plan.actionsRequestedAt ?? new Date(),
    },
  });

  try {
    const generated = await generateDevelopmentPlanActions(prisma, {
      companyId,
      assignmentId,
      userId,
      planContent: plan.planContent,
      contextNotes: notes,
      horizon,
      env,
      fetchImpl,
    });

    if (generated.inProgress && !generated.output) {
      return loadPlanForAssignment(prisma, { companyId, assignmentId });
    }

    if (!generated.output?.actions?.length) {
      throw createError("اقدامات تولیدشده خالی بود", 502, "DEVELOPMENT_ACTIONS_EMPTY");
    }

    const items = generated.output.actions;
    validateActionGraph(
      items.map((item, index) => ({
        sortOrder: index,
        prerequisiteSortOrder:
          typeof item.prerequisiteIndex === "number"
            ? item.prerequisiteIndex
            : null,
      })),
    );

    const created = await prisma.$transaction(async (tx) => {
      await tx.evaluationDevelopmentAction.deleteMany({
        where: { companyId, planId: plan.id },
      });

      const idBySort = new Map();
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        const { startDate, endDate } = resolveActionDateRange({
          startOffsetDays: item.startOffsetDays,
          durationDays: item.durationDays,
          horizon,
        });
        const row = await tx.evaluationDevelopmentAction.create({
          data: {
            companyId,
            planId: plan.id,
            sortOrder: index,
            title: item.title,
            description: item.description,
            startDate: new Date(`${startDate}T00:00:00.000Z`),
            endDate: new Date(`${endDate}T00:00:00.000Z`),
            progressPercent: 0,
          },
        });
        idBySort.set(index, row.id);
      }

      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (typeof item.prerequisiteIndex !== "number") {
          continue;
        }
        const actionId = idBySort.get(index);
        const prerequisiteId = idBySort.get(item.prerequisiteIndex);
        if (actionId && prerequisiteId) {
          await tx.evaluationDevelopmentAction.update({
            where: { id: actionId },
            data: { prerequisiteActionId: prerequisiteId },
          });
        }
      }

      return tx.evaluationDevelopmentPlan.update({
        where: { id: plan.id },
        data: {
          status: "ACTIONS_DRAFT",
          actionsAiRunId: generated.aiRun?.id ?? null,
          actionsError: null,
        },
        include: planInclude,
      });
    });

    return mapDevelopmentPlan(created, { actions: created.actions });
  } catch (error) {
    logDevelopmentPlanOperationFailure(
      backgroundLogger,
      {
        operation: "development_plan_actions_generation",
        companyId,
        assignmentId,
        planId: plan.id,
        userId,
      },
      error,
    );
    await prisma.evaluationDevelopmentPlan.update({
      where: { id: plan.id },
      data: {
        status: "NARRATIVE_READY",
        actionsError: userFacingDevelopmentPlanErrorMessage(error, "actions"),
      },
    });
    throw error;
  }
};

export const updateDevelopmentActionDates = async (
  prisma,
  { companyId, assignmentId, userId, updates },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await prisma.$transaction(async (tx) => {
    await assertCanMutateDevelopmentPlanAsEvaluatee(tx, userId, companyId, assignment);
  });

  const plan = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  if (!plan) {
    throw createError("برنامه توسعه یافت نشد", 404, "DEVELOPMENT_PLAN_NOT_FOUND");
  }
  if (plan.status !== "ACTIONS_DRAFT") {
    throw createError(
      "فقط قبل از تأیید نهایی می‌توانید تاریخ‌ها را تغییر دهید",
      409,
      "DEVELOPMENT_PLAN_NOT_EDITABLE",
    );
  }

  if (!Array.isArray(updates) || updates.length === 0) {
    throw createError("لیست به‌روزرسانی خالی است", 422, "VALIDATION_ERROR");
  }

  const wouldCreatePrerequisiteCycle = (actionId, candidatePrerequisiteId) => {
    if (!candidatePrerequisiteId) {
      return false;
    }
    if (candidatePrerequisiteId === actionId) {
      return true;
    }
    const byId = new Map(plan.actions.map((row) => [row.id, row]));
    let cursor = candidatePrerequisiteId;
    while (cursor) {
      if (cursor === actionId) {
        return true;
      }
      cursor = byId.get(cursor)?.prerequisiteActionId ?? null;
    }
    return false;
  };

  await prisma.$transaction(async (tx) => {
    for (const item of updates) {
      const action = plan.actions.find((row) => row.id === item.actionId);
      if (!action) {
        throw createError("اقدام یافت نشد", 404, "DEVELOPMENT_ACTION_NOT_FOUND");
      }
      if (!item.startDate || !item.endDate) {
        throw createError("تاریخ شروع و پایان الزامی است", 422, "VALIDATION_ERROR");
      }
      if (item.startDate > item.endDate) {
        throw createError("تاریخ پایان باید بعد از شروع باشد", 422, "INVALID_DATE_RANGE");
      }

      let prerequisiteActionId = action.prerequisiteActionId;
      if (Object.prototype.hasOwnProperty.call(item, "prerequisiteActionId")) {
        prerequisiteActionId = item.prerequisiteActionId ?? null;
        if (prerequisiteActionId) {
          const prereq = plan.actions.find((row) => row.id === prerequisiteActionId);
          if (!prereq) {
            throw createError("پیش‌نیاز یافت نشد", 422, "INVALID_PREREQUISITE");
          }
        }
        if (wouldCreatePrerequisiteCycle(action.id, prerequisiteActionId)) {
          throw createError("انتخاب پیش‌نیاز باعث حلقه وابستگی می‌شود", 422, "INVALID_PREREQUISITE");
        }
      }

      await tx.evaluationDevelopmentAction.update({
        where: { id: action.id },
        data: {
          startDate: new Date(`${item.startDate}T00:00:00.000Z`),
          endDate: new Date(`${item.endDate}T00:00:00.000Z`),
          prerequisiteActionId,
        },
      });
    }
  });

  const refreshed = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  return mapDevelopmentPlan(refreshed, { actions: refreshed.actions });
};

export const confirmDevelopmentPlan = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await prisma.$transaction(async (tx) => {
    await assertCanMutateDevelopmentPlanAsEvaluatee(tx, userId, companyId, assignment);
  });

  const plan = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  if (!plan) {
    throw createError("برنامه توسعه یافت نشد", 404, "DEVELOPMENT_PLAN_NOT_FOUND");
  }
  if (plan.status !== "ACTIONS_DRAFT") {
    throw createError(
      "تأیید فقط پس از تولید اقدامات ممکن است",
      409,
      "DEVELOPMENT_PLAN_NOT_CONFIRMABLE",
    );
  }
  if (!plan.actions.length) {
    throw createError("حداقل یک اقدام لازم است", 422, "DEVELOPMENT_ACTIONS_REQUIRED");
  }

  const now = new Date();
  const updated = await prisma.evaluationDevelopmentPlan.update({
    where: { id: plan.id },
    data: {
      status: "LOCKED",
      lockedAt: now,
      lockedByUserId: userId,
    },
    include: planInclude,
  });

  return mapDevelopmentPlan(updated, { actions: updated.actions });
};

export const updateDevelopmentActionProgress = async (
  prisma,
  { companyId, assignmentId, userId, actionId, progressPercent },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await prisma.$transaction(async (tx) => {
    await assertCanMutateDevelopmentPlanAsEvaluatee(tx, userId, companyId, assignment);
  });

  const plan = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  if (!plan || plan.status !== "LOCKED") {
    throw createError(
      "پیشرفت فقط پس از تأیید برنامه قابل ثبت است",
      409,
      "DEVELOPMENT_PLAN_NOT_LOCKED",
    );
  }

  const action = plan.actions.find((row) => row.id === actionId);
  if (!action) {
    throw createError("اقدام یافت نشد", 404, "DEVELOPMENT_ACTION_NOT_FOUND");
  }

  const value = Math.max(0, Math.min(100, Math.round(Number(progressPercent) || 0)));

  await prisma.evaluationDevelopmentAction.update({
    where: { id: actionId },
    data: { progressPercent: value },
  });

  const refreshed = await loadPlanForAssignment(prisma, { companyId, assignmentId });
  return mapDevelopmentPlan(refreshed, { actions: refreshed.actions });
};

const listSummariesWhereForUser = async (prisma, { companyId, userId }) => {
  try {
    await assertCompanyAdmin(prisma, userId, companyId);
    return {
      companyId,
      assignment: {
        evaluationResult: { status: "PUBLISHED" },
      },
    };
  } catch {
    // employee scopes
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: { employee: { select: { id: true, companyId: true } } },
      },
    },
  });
  const employeeId = user?.person?.employee?.id;
  const employeeCompanyId = user?.person?.employee?.companyId;
  if (!employeeId || employeeCompanyId !== companyId) {
    throw createError("دسترسی مجاز نیست", 403, "FORBIDDEN");
  }

  return {
    companyId,
    assignment: {
      evaluationResult: { status: "PUBLISHED" },
      OR: [
        { evaluateeEmployeeId: employeeId },
        { evaluatorEmployeeId: employeeId },
      ],
    },
  };
};

export const listDevelopmentPlanSummaries = async (
  prisma,
  { companyId, userId },
) => {
  const where = await listSummariesWhereForUser(prisma, { companyId, userId });

  const rows = await prisma.evaluationDevelopmentPlan.findMany({
    where,
    include: {
      actions: { orderBy: { sortOrder: "asc" } },
      assignment: {
        select: {
          ...assignmentMetaInclude,
          evaluateeEmployeeId: true,
          evaluatorEmployeeId: true,
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return rows.map(mapDevelopmentPlanSummary);
};

const DEVELOPMENT_PLAN_STATUSES = new Set([
  "NOT_REQUESTED",
  "GENERATING_NARRATIVE",
  "NARRATIVE_READY",
  "GENERATING_ACTIONS",
  "ACTIONS_DRAFT",
  "LOCKED",
  "FAILED",
]);

export const listDevelopmentPlanActionCatalog = async (
  prisma,
  { companyId, userId, q, planStatus, page, pageSize },
) => {
  const planScope = await listSummariesWhereForUser(prisma, { companyId, userId });
  const planFilter = { ...planScope };
  if (planStatus && DEVELOPMENT_PLAN_STATUSES.has(planStatus)) {
    planFilter.status = planStatus;
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const size = Math.min(50, Math.max(5, Number(pageSize) || 20));
  const term = typeof q === "string" ? q.trim() : "";

  const actionWhere = {
    companyId,
    plan: planFilter,
    ...(term
      ? {
          OR: [
            { title: { contains: term, mode: "insensitive" } },
            { description: { contains: term, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, rows] = await prisma.$transaction([
    prisma.evaluationDevelopmentAction.count({ where: actionWhere }),
    prisma.evaluationDevelopmentAction.findMany({
      where: actionWhere,
      include: {
        plan: {
          include: {
            assignment: { select: assignmentMetaInclude },
          },
        },
      },
      orderBy: [{ updatedAt: "desc" }],
      skip: (pageNum - 1) * size,
      take: size,
    }),
  ]);

  return {
    items: rows.map((row) =>
      mapDevelopmentPlanActionCatalogItem(row, row.plan),
    ),
    total,
    page: pageNum,
    pageSize: size,
  };
};