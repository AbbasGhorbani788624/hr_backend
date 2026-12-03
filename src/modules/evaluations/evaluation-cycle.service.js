import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";
import {
  assertCycleCancelAllowed,
  assertCyclePatchAllowed,
  assertStatusTransition,
  buildPatchedCycleDates,
  assertPatchFieldsForCycleStatus,
  parseCycleDateOnly,
  validateCyclePeriod,
} from "./evaluation-cycle.validation.js";

const parseDateOnly = (value, fieldName) => {
  const parsed = parseCycleDateOnly(value, fieldName);
  if (!parsed) {
    throw createError(`${fieldName} الزامی است`, 400, "INVALID_DATE");
  }
  return parsed;
};

const cycleSelect = {
  id: true,
  companyId: true,
  name: true,
  description: true,
  evaluationCategory: true,
  periodType: true,
  startDate: true,
  endDate: true,
  evaluationStart: true,
  evaluationEnd: true,
  allowTopDown: true,
  allowBottomUp: true,
  allowPeer: true,
  allowSelf: true,
  peerSelectionMode: true,
  peerMaxCount: true,
  peerSameDepartmentOnly: true,
  peerSameLevelOnly: true,
  isAnonymous: true,
  status: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
};

const mapCycle = (row) => ({
  ...row,
  startDate:
    row.startDate instanceof Date ? row.startDate.toISOString().slice(0, 10) : row.startDate,
  endDate: row.endDate instanceof Date ? row.endDate.toISOString().slice(0, 10) : row.endDate,
  evaluationStart:
    row.evaluationStart instanceof Date
      ? row.evaluationStart.toISOString()
      : row.evaluationStart,
  evaluationEnd:
    row.evaluationEnd instanceof Date ? row.evaluationEnd.toISOString() : row.evaluationEnd,
  createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
  updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
});

const countSnapshotAssignments = (tx, { companyId, cycleId }) =>
  tx.evaluationAssignment.count({
    where: {
      companyId,
      cycleId,
      snapshot: { not: null },
    },
  });

export const listEvaluationCycles = async (prisma, { companyId, query = {} }) => {
  const where = { companyId };
  if (query.status) {
    where.status = query.status;
  }

  const rows = await prisma.evaluationCycle.findMany({
    where,
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    select: {
      ...cycleSelect,
      _count: { select: { assignments: true } },
    },
  });

  return rows.map((row) => ({
    ...mapCycle(row),
    assignmentCount: row._count.assignments,
    _count: undefined,
  }));
};

export const getEvaluationCycle = async (prisma, { companyId, cycleId }) => {
  const row = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
    select: {
      ...cycleSelect,
      _count: { select: { assignments: true } },
    },
  });
  if (!row) {
    throw createError("چرخه ارزیابی پیدا نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }
  return {
    ...mapCycle(row),
    assignmentCount: row._count.assignments,
  };
};

export const createEvaluationCycle = async (
  prisma,
  { companyId, actorUserId, payload },
) => {
  const startDate = parseDateOnly(payload.startDate, "تاریخ شروع دوره");
  const endDate = parseDateOnly(payload.endDate, "تاریخ پایان دوره");
  if (endDate < startDate) {
    throw createError("تاریخ پایان دوره باید بعد از تاریخ شروع باشد", 400, "INVALID_CYCLE_PERIOD");
  }

  const evaluationStart = payload.evaluationStart
    ? new Date(payload.evaluationStart)
    : startDate;
  const evaluationEnd = payload.evaluationEnd
    ? new Date(payload.evaluationEnd)
    : endDate;
  if (evaluationEnd < evaluationStart) {
    throw createError(
      "پایان بازه ارزیابی باید بعد از شروع آن باشد",
      400,
      "INVALID_EVALUATION_WINDOW",
    );
  }

  const created = await prisma.evaluationCycle.create({
    data: {
      companyId,
      name: payload.name,
      description: payload.description ?? null,
      evaluationCategory: payload.evaluationCategory,
      periodType: payload.periodType,
      startDate,
      endDate,
      evaluationStart,
      evaluationEnd,
      allowTopDown: payload.allowTopDown ?? false,
      allowBottomUp: payload.allowBottomUp ?? false,
      allowPeer: payload.allowPeer ?? false,
      allowSelf: payload.allowSelf ?? true,
      peerSelectionMode: payload.peerSelectionMode ?? null,
      peerMaxCount: payload.peerMaxCount ?? null,
      peerSameDepartmentOnly: payload.peerSameDepartmentOnly ?? false,
      peerSameLevelOnly: payload.peerSameLevelOnly ?? false,
      isAnonymous: payload.isAnonymous ?? false,
      status: payload.status ?? "DRAFT",
      createdById: actorUserId,
    },
    select: cycleSelect,
  });

  return mapCycle(created);
};

export const patchEvaluationCycle = async (
  prisma,
  { companyId, cycleId, userId, patch, ipAddress = null },
) => {
  return prisma.$transaction(async (tx) => {
    const current = await tx.evaluationCycle.findFirst({
      where: { id: cycleId, companyId },
      select: cycleSelect,
    });
    assertCyclePatchAllowed(current);

    const hasSnapshotAssignment =
      (await countSnapshotAssignments(tx, { companyId, cycleId })) > 0;
    assertPatchFieldsForCycleStatus(current.status, patch, { hasSnapshotAssignment });

    const nextStatus = patch.status ?? current.status;
    assertStatusTransition(current.status, nextStatus);

    const dates = buildPatchedCycleDates(current, patch);

    const updated = await tx.evaluationCycle.update({
      where: { id: cycleId },
      data: {
        ...(hasOwn(patch, "name") ? { name: patch.name } : {}),
        ...(hasOwn(patch, "description") ? { description: patch.description } : {}),
        ...(hasOwn(patch, "evaluationCategory")
          ? { evaluationCategory: patch.evaluationCategory }
          : {}),
        ...(hasOwn(patch, "periodType") ? { periodType: patch.periodType } : {}),
        ...dates,
        ...(hasOwn(patch, "allowTopDown") ? { allowTopDown: patch.allowTopDown } : {}),
        ...(hasOwn(patch, "allowBottomUp") ? { allowBottomUp: patch.allowBottomUp } : {}),
        ...(hasOwn(patch, "allowPeer") ? { allowPeer: patch.allowPeer } : {}),
        ...(hasOwn(patch, "allowSelf") ? { allowSelf: patch.allowSelf } : {}),
        ...(hasOwn(patch, "peerSelectionMode")
          ? { peerSelectionMode: patch.peerSelectionMode }
          : {}),
        ...(hasOwn(patch, "peerMaxCount") ? { peerMaxCount: patch.peerMaxCount } : {}),
        ...(hasOwn(patch, "peerSameDepartmentOnly")
          ? { peerSameDepartmentOnly: patch.peerSameDepartmentOnly }
          : {}),
        ...(hasOwn(patch, "peerSameLevelOnly")
          ? { peerSameLevelOnly: patch.peerSameLevelOnly }
          : {}),
        ...(hasOwn(patch, "isAnonymous") ? { isAnonymous: patch.isAnonymous } : {}),
        status: nextStatus,
      },
      select: cycleSelect,
    });

    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        action: "EVALUATION_CYCLE_UPDATED",
        entityType: "EVALUATION_CYCLE",
        entityId: cycleId,
        oldValues: {
          status: current.status,
          name: current.name,
          startDate: current.startDate,
          endDate: current.endDate,
        },
        newValues: {
          status: updated.status,
          name: updated.name,
          startDate: updated.startDate,
          endDate: updated.endDate,
        },
        ipAddress,
      },
    });

    return mapCycle(updated);
  });
};

export const cancelEvaluationCycle = async (
  prisma,
  { companyId, cycleId, userId, reason = null, ipAddress = null },
) => {
  return prisma.$transaction(async (tx) => {
    const current = await tx.evaluationCycle.findFirst({
      where: { id: cycleId, companyId },
      select: cycleSelect,
    });
    assertCycleCancelAllowed(current);

    const updated = await tx.evaluationCycle.update({
      where: { id: cycleId },
      data: { status: "CANCELLED" },
      select: cycleSelect,
    });

    const cancelledAssignments = await tx.evaluationAssignment.updateMany({
      where: {
        companyId,
        cycleId,
        status: { in: ["PENDING", "IN_PROGRESS"] },
      },
      data: { status: "CANCELLED" },
    });

    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        action: "EVALUATION_CYCLE_CANCELLED",
        entityType: "EVALUATION_CYCLE",
        entityId: cycleId,
        oldValues: { status: current.status },
        newValues: {
          status: "CANCELLED",
          reason,
          cancelledAssignmentCount: cancelledAssignments.count,
        },
        ipAddress,
      },
    });

    return {
      ...mapCycle(updated),
      cancelledAssignmentCount: cancelledAssignments.count,
    };
  });
};

export { validateCyclePeriod, parseCycleDateOnly };