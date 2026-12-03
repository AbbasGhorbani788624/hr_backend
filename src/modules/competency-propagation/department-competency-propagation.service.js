import { createError } from "../../errors/error.js";
import {
  listPositionIdsForPropagationScope,
  isPropagationEffectiveOnDate,
} from "../competency-effective/competency-effective-resolution.service.js";
import { isDepartmentInSubtree } from "../departments/department-tree.js";
import { assertPropagationActor } from "./department-competency-propagation.authorization.js";
import {
  assertNoOverlappingActivePropagation,
  assertPropagationDateRange,
  parseOptionalDate,
} from "./department-competency-propagation.validation.js";

const propagationSelect = {
  id: true,
  companyId: true,
  departmentId: true,
  sourceProfileId: true,
  scopeMode: true,
  includeFuturePositions: true,
  effectiveFrom: true,
  effectiveTo: true,
  status: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  cancelledAt: true,
  cancelledById: true,
  positionTargets: {
    select: { id: true, positionId: true, createdAt: true },
  },
  sourceProfile: {
    select: {
      id: true,
      scope: true,
      departmentId: true,
      status: true,
      version: true,
    },
  },
};

const mapPropagation = (row) => ({
  ...row,
  effectiveFrom: row.effectiveFrom
    ? toDateString(row.effectiveFrom)
    : null,
  effectiveTo: row.effectiveTo ? toDateString(row.effectiveTo) : null,
  createdAt: row.createdAt?.toISOString?.() ?? row.createdAt,
  updatedAt: row.updatedAt?.toISOString?.() ?? row.updatedAt,
  cancelledAt: row.cancelledAt?.toISOString?.() ?? row.cancelledAt,
});

const toDateString = (value) => {
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
};

const assertSourceProfile = async (tx, companyId, departmentId, sourceProfileId) => {
  const profile = await tx.entityProfile.findFirst({
    where: { id: sourceProfileId, companyId },
    select: {
      id: true,
      scope: true,
      departmentId: true,
      status: true,
    },
  });
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }
  if (profile.scope !== "DEPARTMENT" || profile.departmentId !== departmentId) {
    throw createError(
      "پروفایل باید متعلق به همان واحد سازمانی باشد",
      400,
      "PROPAGATION_PROFILE_SCOPE_MISMATCH",
    );
  }
  if (profile.status !== "ACTIVE" && profile.status !== "SUPERSEDED") {
    throw createError(
      "پروفایل باید فعال باشد",
      409,
      "PROPAGATION_PROFILE_NOT_ACTIVE",
    );
  }
  return profile;
};

const assertPositionsBelongToScope = async (
  tx,
  companyId,
  departmentId,
  scopeMode,
  positionIds,
) => {
  const allowed = new Set(
    await listPositionIdsForPropagationScope(
      tx,
      companyId,
      departmentId,
      scopeMode,
      scopeMode === "SELECTED_POSITIONS" ? positionIds : [],
    ),
  );

  const conflicts = [];
  for (const positionId of positionIds) {
    const position = await tx.position.findFirst({
      where: { id: positionId, companyId, status: "ACTIVE" },
      select: { id: true, departmentId: true, title: true },
    });
    if (!position) {
      conflicts.push({ positionId, reason: "POSITION_NOT_FOUND" });
      continue;
    }
    if (scopeMode === "SELECTED_POSITIONS" && !allowed.has(positionId)) {
      conflicts.push({ positionId, reason: "POSITION_NOT_IN_SELECTED_LIST" });
      continue;
    }
    if (scopeMode === "DIRECT_POSITIONS" && position.departmentId !== departmentId) {
      conflicts.push({ positionId, reason: "POSITION_NOT_IN_DEPARTMENT" });
      continue;
    }
    if (scopeMode === "SUBTREE_POSITIONS") {
      const inTree = await isDepartmentInSubtree(
        tx,
        companyId,
        departmentId,
        position.departmentId,
      );
      if (!inTree) {
        conflicts.push({ positionId, reason: "POSITION_NOT_IN_SUBTREE" });
      }
    }
  }
  return conflicts;
};

export const listDepartmentCompetencyPropagations = async (
  prisma,
  { companyId, departmentId, actorUserId, status, sourceProfileId },
) => {
  await assertPropagationActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId,
    action: "read",
  });

  const rows = await prisma.departmentCompetencyPropagation.findMany({
    where: {
      companyId,
      departmentId,
      ...(status ? { status } : {}),
      ...(sourceProfileId ? { sourceProfileId } : {}),
    },
    select: propagationSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  return rows.map(mapPropagation);
};

export const createDepartmentCompetencyPropagation = async (
  prisma,
  {
    companyId,
    departmentId,
    actorUserId,
    sourceProfileId,
    scopeMode,
    includeFuturePositions = true,
    effectiveFrom = null,
    effectiveTo = null,
    positionIds = [],
  },
) => {
  await assertPropagationActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId,
    action: "write",
  });

  const department = await prisma.department.findFirst({
    where: { id: departmentId, companyId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!department) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  await assertSourceProfile(prisma, companyId, departmentId, sourceProfileId);

  const from = parseOptionalDate(effectiveFrom, "تاریخ شروع اعتبار");
  const to = parseOptionalDate(effectiveTo, "تاریخ پایان اعتبار");
  assertPropagationDateRange(from, to);

  if (scopeMode === "SELECTED_POSITIONS" && positionIds.length === 0) {
    throw createError(
      "برای تخصیص انتخابی باید حداقل یک پست انتخاب شود",
      400,
      "PROPAGATION_POSITIONS_REQUIRED",
    );
  }

  const targetPositionIds =
    scopeMode === "SELECTED_POSITIONS"
      ? [...new Set(positionIds)]
      : await listPositionIdsForPropagationScope(
          prisma,
          companyId,
          departmentId,
          scopeMode,
          [],
        );

  const positionConflicts = await assertPositionsBelongToScope(
    prisma,
    companyId,
    departmentId,
    scopeMode,
    targetPositionIds,
  );

  return prisma.$transaction(async (tx) => {
    await assertNoOverlappingActivePropagation(tx, {
      companyId,
      departmentId,
      sourceProfileId,
      scopeMode,
      effectiveFrom: from,
      effectiveTo: to,
    });

    const created = await tx.departmentCompetencyPropagation.create({
      data: {
        companyId,
        departmentId,
        sourceProfileId,
        scopeMode,
        includeFuturePositions,
        effectiveFrom: from,
        effectiveTo: to,
        status: "ACTIVE",
        createdById: actorUserId,
        ...(scopeMode === "SELECTED_POSITIONS"
          ? {
              positionTargets: {
                create: targetPositionIds.map((positionId) => ({
                  companyId,
                  positionId,
                })),
              },
            }
          : {}),
      },
      select: propagationSelect,
    });

    return {
      propagation: mapPropagation(created),
      matchedPositionIds: targetPositionIds,
      positionConflicts,
    };
  });
};

export const cancelDepartmentCompetencyPropagation = async (
  prisma,
  { companyId, departmentId, propagationId, actorUserId, reason = null },
) => {
  await assertPropagationActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId,
    action: "write",
  });

  const row = await prisma.departmentCompetencyPropagation.findFirst({
    where: { id: propagationId, companyId, departmentId },
    select: propagationSelect,
  });
  if (!row) {
    throw createError("تخصیص پیدا نشد", 404, "PROPAGATION_NOT_FOUND");
  }
  if (row.status === "CANCELLED") {
    return mapPropagation(row);
  }

  const updated = await prisma.departmentCompetencyPropagation.update({
    where: { id: propagationId },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelledById: actorUserId,
      updatedAt: new Date(),
    },
    select: propagationSelect,
  });

  await prisma.auditLog.create({
    data: {
      companyId,
      userId: actorUserId,
      action: "DEPARTMENT_COMPETENCY_PROPAGATION_CANCELLED",
      entityType: "DEPARTMENT_COMPETENCY_PROPAGATION",
      entityId: propagationId,
      oldValues: { status: "ACTIVE" },
      newValues: { status: "CANCELLED", reason },
    },
  });

  return mapPropagation(updated);
};

export const patchDepartmentCompetencyPropagation = async (
  prisma,
  {
    companyId,
    departmentId,
    propagationId,
    actorUserId,
    includeFuturePositions,
    effectiveFrom,
    effectiveTo,
    positionIds,
  },
) => {
  await assertPropagationActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId,
    action: "write",
  });

  const existing = await prisma.departmentCompetencyPropagation.findFirst({
    where: { id: propagationId, companyId, departmentId, status: "ACTIVE" },
    select: { id: true, scopeMode: true, sourceProfileId: true },
  });
  if (!existing) {
    throw createError("تخصیص فعال پیدا نشد", 404, "PROPAGATION_NOT_FOUND");
  }

  const from =
    effectiveFrom === undefined
      ? undefined
      : parseOptionalDate(effectiveFrom, "تاریخ شروع اعتبار");
  const to =
    effectiveTo === undefined
      ? undefined
      : parseOptionalDate(effectiveTo, "تاریخ پایان اعتبار");
  if (from !== undefined || to !== undefined) {
    const current = await prisma.departmentCompetencyPropagation.findFirst({
      where: { id: propagationId },
      select: { effectiveFrom: true, effectiveTo: true },
    });
    assertPropagationDateRange(
      from ?? current.effectiveFrom,
      to ?? current.effectiveTo,
    );
  }

  return prisma.$transaction(async (tx) => {
    if (from !== undefined || to !== undefined) {
      await assertNoOverlappingActivePropagation(tx, {
        companyId,
        departmentId,
        sourceProfileId: existing.sourceProfileId,
        scopeMode: existing.scopeMode,
        excludeId: propagationId,
        effectiveFrom: from ?? undefined,
        effectiveTo: to ?? undefined,
      });
    }

    if (
      existing.scopeMode === "SELECTED_POSITIONS" &&
      Array.isArray(positionIds)
    ) {
      const conflicts = await assertPositionsBelongToScope(
        tx,
        companyId,
        departmentId,
        "SELECTED_POSITIONS",
        positionIds,
      );
      await tx.departmentCompetencyPropagationPosition.deleteMany({
        where: { propagationId, companyId },
      });
      if (positionIds.length > 0) {
        await tx.departmentCompetencyPropagationPosition.createMany({
          data: positionIds.map((positionId) => ({
            companyId,
            propagationId,
            positionId,
          })),
        });
      }
      if (conflicts.length > 0) {
        throw createError(
          "برخی پست‌ها در دامنه معتبر نیستند",
          409,
          "PROPAGATION_POSITION_CONFLICT",
          { conflicts },
        );
      }
    }

    const updated = await tx.departmentCompetencyPropagation.update({
      where: { id: propagationId },
      data: {
        ...(includeFuturePositions !== undefined
          ? { includeFuturePositions }
          : {}),
        ...(from !== undefined ? { effectiveFrom: from } : {}),
        ...(to !== undefined ? { effectiveTo: to } : {}),
      },
      select: propagationSelect,
    });

    return mapPropagation(updated);
  });
};

export const previewPropagationPositions = async (
  prisma,
  {
    companyId,
    departmentId,
    actorUserId,
    scopeMode,
    positionIds = [],
    asOfDate,
  },
) => {
  await assertPropagationActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId,
    action: "read",
  });

  const ids = await listPositionIdsForPropagationScope(
    prisma,
    companyId,
    departmentId,
    scopeMode,
    scopeMode === "SELECTED_POSITIONS" ? positionIds : [],
  );

  const conflicts = await assertPositionsBelongToScope(
    prisma,
    companyId,
    departmentId,
    scopeMode,
    ids,
  );

  const activePropagations = await prisma.departmentCompetencyPropagation.findMany({
    where: { companyId, departmentId, status: "ACTIVE" },
    select: propagationSelect,
  });
  const effective = activePropagations.filter((row) =>
    isPropagationEffectiveOnDate(row, asOfDate ?? new Date().toISOString().slice(0, 10)),
  );

  return {
    positionIds: ids,
    positionConflicts: conflicts,
    activePropagations: effective.map(mapPropagation),
  };
};

export const listPositionsWithPropagations = async (
  prisma,
  { companyId, departmentId, actorUserId, asOfDate },
) => {
  await assertPropagationActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId,
    action: "read",
  });

  const propagations = await listDepartmentCompetencyPropagations(prisma, {
    companyId,
    departmentId,
    actorUserId,
    status: "ACTIVE",
  });
  const effectiveDate = asOfDate ?? new Date().toISOString().slice(0, 10);

  const byPosition = new Map();
  for (const propagation of propagations) {
    if (!isPropagationEffectiveOnDate(propagation, effectiveDate)) {
      continue;
    }
    const positionIds = await listPositionIdsForPropagationScope(
      prisma,
      companyId,
      departmentId,
      propagation.scopeMode,
      propagation.positionTargets?.map((row) => row.positionId) ?? [],
    );
    for (const positionId of positionIds) {
      const bucket = byPosition.get(positionId) ?? [];
      bucket.push(propagation.id);
      byPosition.set(positionId, bucket);
    }
  }

  return [...byPosition.entries()].map(([positionId, propagationIds]) => ({
    positionId,
    propagationIds,
  }));
};