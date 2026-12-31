import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";
import { allocateDraftVersionCode } from "./org-structure-version-draft-code-allocation.service.js";
import { normalizeDepartmentUnitRole } from "../departments/department.validation.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";
import { assertOrgStructureVersionCreate } from "./org-structure-version.authorization.js";
import { assertOrgStructureVersionDraftEditable } from "./org-structure-version-lock.util.js";
import {
  normalizeIncomingDraftPositionRelations,
  validateDraftPositionRelationRows,
} from "./org-structure-version-draft-position-relations.validation.js";
import {
  assertDraftDepartmentParent,
  assertNoDepartmentCycleAfterChange,
  assertUniqueSnapshotDepartmentCode,
  assertUniqueSnapshotPositionCode,
  clearOtherDraftSalesUnits,
  loadSnapshotDepartment,
  loadSnapshotOrgLevel,
  loadSnapshotPosition,
  mapDepartmentRowToContent,
  mapPositionRowToContent,
  requireEditableDraftVersion,
} from "./org-structure-version-draft.util.js";
import {
  insertSnapshotJobFamilies,
  insertSnapshotJobLevels,
  insertSnapshotOrgLevels,
  loadLiveJobFamiliesForSnapshot,
  loadLiveJobLevelsForSnapshot,
  loadLiveOrgLevelsForSnapshot,
} from "./draft-org-level-seed.js";
import { captureLiveStructureWithoutAssignments } from "./live-structure-snapshot.capture.js";
import { appendOrgStructureSnapshotPartial } from "./snapshot-persist.js";
import { getOrgStructureVersionContent } from "./org-structure-version.service.js";
import {
  assertDraftJobDeletable,
  assertDraftJobFamilyDeletable,
  assertDraftJobFamilyParentInVersion,
  assertDraftJobLevelDeletable,
  assertDraftJobParentInVersion,
  assertNoDraftJobFamilyHierarchyCycle,
  assertNoDraftJobHierarchyCycle,
} from "./org-structure-version-draft-job.validation.js";
import {
  applyDraftDepartmentDeactivation,
  assertDraftJobDeactivatable,
  assertDraftJobParentChainActive,
  assertDraftPositionDeactivatable,
} from "./org-structure-version-draft-deactivation.validation.js";

const auditDraftMutation = async (
  tx,
  { companyId, userId, action, versionId, entityId, newValues = null, oldValues = null },
) =>
  auditOrgStructureLifecycle(tx, {
    companyId,
    userId,
    action,
    entityType: "ORG_STRUCTURE_VERSION",
    entityId: entityId ?? versionId,
    newValues: { versionId, ...newValues },
    oldValues: oldValues ? { versionId, ...oldValues } : null,
  });

const assertDraftManagerPosition = async (
  tx,
  {
    companyId,
    versionId,
    departmentEntityId,
    parentEntityId,
    managerPositionEntityId,
  },
) => {
  if (managerPositionEntityId == null) {
    return;
  }
  const position = await loadSnapshotPosition(tx, {
    companyId,
    versionId,
    entityId: managerPositionEntityId,
  });
  const parent = parentEntityId
    ? await tx.orgStructureVersionDepartment.findFirst({
        where: { versionId, companyId, entityId: parentEntityId },
        select: { managerPositionEntityId: true },
      })
    : null;

  const inSameDepartment =
    departmentEntityId != null && position.departmentEntityId === departmentEntityId;
  const isParentManagerSeat =
    parent?.managerPositionEntityId != null &&
    parent.managerPositionEntityId === managerPositionEntityId;
  const isUnlinkedPendingNewUnit =
    departmentEntityId == null && position.departmentEntityId == null;

  if (inSameDepartment || isParentManagerSeat || isUnlinkedPendingNewUnit) {
    return;
  }

  throw createError(
    "پست مدیریتی باید متعلق به همین واحد در Snapshot یا پست مدیر واحد والد باشد",
    400,
    "DRAFT_MANAGER_POSITION_NOT_ALLOWED",
  );
};

const resolveOrgLevelDenorm = async (tx, { companyId, versionId, entityId }) => {
  if (entityId == null) {
    return {
      organizationalLevelEntityId: null,
      orgLevelName: null,
      orgLevelCode: null,
      orgLevelRank: null,
    };
  }
  const level = await loadSnapshotOrgLevel(tx, { companyId, versionId, entityId });
  return {
    organizationalLevelEntityId: level.entityId,
    orgLevelName: level.name,
    orgLevelCode: level.code,
    orgLevelRank: level.rank,
  };
};

const removePositionFromDraftSnapshot = async (
  tx,
  { companyId, versionId, positionEntityIds },
) => {
  const ids = [...positionEntityIds];
  if (ids.length === 0) {
    return;
  }

  await tx.orgStructureVersionDepartment.updateMany({
    where: {
      versionId,
      companyId,
      managerPositionEntityId: { in: ids },
    },
    data: { managerPositionEntityId: null },
  });

  await tx.orgStructureVersionPositionRelation.deleteMany({
    where: {
      versionId,
      companyId,
      OR: [
        { parentPositionEntityId: { in: ids } },
        { childPositionEntityId: { in: ids } },
      ],
    },
  });

  await tx.orgStructureVersionPositionJobLink.deleteMany({
    where: {
      versionId,
      companyId,
      positionEntityId: { in: ids },
    },
  });

  await tx.orgStructureVersionEmployeePositionAssignment.deleteMany({
    where: {
      versionId,
      companyId,
      positionEntityId: { in: ids },
    },
  });

  await tx.orgStructureVersionPosition.deleteMany({
    where: { versionId, companyId, entityId: { in: ids } },
  });
};

export const patchOrgStructureVersionDraftMeta = async (
  prisma,
  { companyId, versionId, actorUserId, title, description },
) =>
  prisma.$transaction(async (tx) => {
    const version = await requireEditableDraftVersion(tx, {
      companyId,
      versionId,
      actorUserId,
    });

    const data = {};
    if (title !== undefined) {
      data.title = normalizeText(title);
    }
    if (description !== undefined) {
      data.description = normalizeNullableText(description);
    }
    if (Object.keys(data).length === 0) {
      return {
        id: version.id,
        title: version.title,
        versionNumber: version.versionNumber,
        status: version.status,
      };
    }

    const updated = await tx.orgStructureVersion.update({
      where: { id: versionId },
      data,
      select: { id: true, title: true, description: true, versionNumber: true, status: true },
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_META_UPDATED",
      versionId,
      newValues: data,
      oldValues: { title: version.title },
    });

    return updated;
  });

export const deleteProposedOrgStructureVersion = async (
  prisma,
  { companyId, versionId, actorUserId },
) =>
  prisma.$transaction(async (tx) => {
    const version = await requireEditableDraftVersion(tx, {
      companyId,
      versionId,
      actorUserId,
    });

    await tx.orgStructureVersion.delete({
      where: { id: versionId },
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_DELETED",
      versionId,
      oldValues: {
        versionNumber: version.versionNumber,
        title: version.title,
      },
    });

    return { deleted: true, versionId };
  });

export const createDraftDepartment = async (
  prisma,
  { companyId, versionId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });

    const parentEntityId = input.parentEntityId ?? null;
    const entityId = randomUUID();
    let code =
      input.code === undefined ? undefined : normalizeNullableText(input.code);

    await assertDraftDepartmentParent(tx, {
      companyId,
      versionId,
      departmentEntityId: entityId,
      parentEntityId,
    });

    await assertNoDepartmentCycleAfterChange(tx, {
      companyId,
      versionId,
      mutate: (rows) => [
        ...rows,
        { entityId, parentEntityId, name: input.name ?? "" },
      ],
    });

    await assertDraftManagerPosition(tx, {
      companyId,
      versionId,
      departmentEntityId: entityId,
      parentEntityId,
      managerPositionEntityId: input.managerPositionEntityId ?? null,
    });

    if (!code) {
      code = await allocateDraftVersionCode(tx, {
        companyId,
        versionId,
        sequenceKey: "UNIT",
      });
    }
    await assertUniqueSnapshotDepartmentCode(tx, {
      companyId,
      versionId,
      code,
    });

    const orgLevelDenorm = await resolveOrgLevelDenorm(tx, {
      companyId,
      versionId,
      entityId: input.organizationalLevelEntityId ?? null,
    });

    const isSalesUnit = input.isSalesUnit === true;
    if (isSalesUnit) {
      await clearOtherDraftSalesUnits(tx, {
        companyId,
        versionId,
        exceptDepartmentEntityId: entityId,
      });
    }

    const row = await tx.orgStructureVersionDepartment.create({
      data: {
        id: randomUUID(),
        versionId,
        companyId,
        entityId,
        parentEntityId,
        name: normalizeText(input.name),
        code,
        description: normalizeNullableText(input.description),
        mission: normalizeNullableText(input.mission),
        process: normalizeNullableText(input.process),
        supplementaryDescription: normalizeNullableText(input.supplementaryDescription),
        ...orgLevelDenorm,
        managerPositionEntityId: input.managerPositionEntityId ?? null,
        unitRole: normalizeDepartmentUnitRole(input.unitRole ?? null),
        isSalesUnit,
        status: input.status ?? "ACTIVE",
      },
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_DEPARTMENT_CREATED",
      versionId,
      entityId,
      newValues: { entityId, name: row.name, code: row.code },
    });

    return mapDepartmentRowToContent(row);
  });

export const updateDraftDepartment = async (
  prisma,
  { companyId, versionId, entityId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await loadSnapshotDepartment(tx, { companyId, versionId, entityId });

    const parentEntityId = input.parentEntityId !== undefined ? input.parentEntityId : current.parentEntityId;
    if (input.parentEntityId !== undefined) {
      await assertDraftDepartmentParent(tx, {
        companyId,
        versionId,
        departmentEntityId: entityId,
        parentEntityId,
      });
      await assertNoDepartmentCycleAfterChange(tx, {
        companyId,
        versionId,
        mutate: (rows) =>
          rows.map((row) =>
            row.entityId === entityId
              ? { ...row, parentEntityId: input.parentEntityId ?? null }
              : row,
          ),
      });
    }

    const managerPositionEntityId =
      input.managerPositionEntityId !== undefined
        ? input.managerPositionEntityId
        : current.managerPositionEntityId;

    await assertDraftManagerPosition(tx, {
      companyId,
      versionId,
      departmentEntityId: entityId,
      parentEntityId,
      managerPositionEntityId,
    });

    const code =
      input.code !== undefined ? normalizeNullableText(input.code) : current.code;
    if (code && code !== current.code) {
      await assertUniqueSnapshotDepartmentCode(tx, {
        companyId,
        versionId,
        code,
        exceptEntityId: entityId,
      });
    }

    let orgLevelDenorm = {};
    if (input.organizationalLevelEntityId !== undefined) {
      orgLevelDenorm = await resolveOrgLevelDenorm(tx, {
        companyId,
        versionId,
        entityId: input.organizationalLevelEntityId,
      });
    }

    const isSalesUnit =
      input.isSalesUnit !== undefined ? input.isSalesUnit === true : current.isSalesUnit;
    if (isSalesUnit) {
      await clearOtherDraftSalesUnits(tx, {
        companyId,
        versionId,
        exceptDepartmentEntityId: entityId,
      });
    }

    if (input.status === "INACTIVE" && current.status !== "INACTIVE") {
      await applyDraftDepartmentDeactivation(tx, { companyId, versionId, entityId });
    }

    const data = {
      ...(input.name !== undefined ? { name: normalizeText(input.name) } : {}),
      ...(input.code !== undefined ? { code } : {}),
      ...(input.description !== undefined
        ? { description: normalizeNullableText(input.description) }
        : {}),
      ...(input.mission !== undefined ? { mission: normalizeNullableText(input.mission) } : {}),
      ...(input.process !== undefined ? { process: normalizeNullableText(input.process) } : {}),
      ...(input.supplementaryDescription !== undefined
        ? {
            supplementaryDescription: normalizeNullableText(input.supplementaryDescription),
          }
        : {}),
      ...(input.parentEntityId !== undefined ? { parentEntityId } : {}),
      ...(input.managerPositionEntityId !== undefined
        ? { managerPositionEntityId: input.managerPositionEntityId ?? null }
        : {}),
      ...(input.unitRole !== undefined
        ? { unitRole: normalizeDepartmentUnitRole(input.unitRole) }
        : {}),
      ...(input.isSalesUnit !== undefined ? { isSalesUnit } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...orgLevelDenorm,
    };

    const updated = await tx.orgStructureVersionDepartment.update({
      where: { id: current.id },
      data,
    });

    if (input.name !== undefined) {
      await tx.orgStructureVersionPosition.updateMany({
        where: { versionId, companyId, departmentEntityId: entityId },
        data: { departmentName: updated.name },
      });
    }

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_DEPARTMENT_UPDATED",
      versionId,
      entityId,
      newValues: data,
    });

    return mapDepartmentRowToContent(updated);
  });

export const reparentDraftDepartment = async (
  prisma,
  { companyId, versionId, entityId, actorUserId, parentEntityId },
) =>
  updateDraftDepartment(prisma, {
    companyId,
    versionId,
    entityId,
    actorUserId,
    input: { parentEntityId: parentEntityId ?? null },
  });

export const deleteDraftDepartment = async (
  prisma,
  { companyId, versionId, entityId, actorUserId },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await loadSnapshotDepartment(tx, { companyId, versionId, entityId });

    const childCount = await tx.orgStructureVersionDepartment.count({
      where: { versionId, companyId, parentEntityId: entityId },
    });
    if (childCount > 0) {
      throw createError(
        "حذف واحد دارای زیرواحد در این نسخه ممکن نیست؛ ابتدا زیرواحدها را حذف یا منتقل کنید",
        409,
        "DRAFT_DEPARTMENT_HAS_CHILDREN",
      );
    }

    const positions = await tx.orgStructureVersionPosition.findMany({
      where: { versionId, companyId, departmentEntityId: entityId },
      select: { entityId: true },
    });
    const positionIds = positions.map((row) => row.entityId);

    await removePositionFromDraftSnapshot(tx, {
      companyId,
      versionId,
      positionEntityIds: positionIds,
    });

    await tx.orgStructureVersionDepartment.delete({
      where: { id: current.id },
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_DEPARTMENT_DELETED",
      versionId,
      entityId,
      oldValues: { name: current.name, code: current.code },
    });

    return { deleted: true, entityId };
  });

export const createDraftPosition = async (
  prisma,
  { companyId, versionId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });

    const entityId = randomUUID();
    let departmentName = null;
    if (input.departmentEntityId != null) {
      const dept = await loadSnapshotDepartment(tx, {
        companyId,
        versionId,
        entityId: input.departmentEntityId,
      });
      departmentName = dept.name;
    }

    let positionCode =
      input.positionCode === undefined
        ? undefined
        : normalizeNullableText(input.positionCode);
    if (!positionCode) {
      positionCode = await allocateDraftVersionCode(tx, {
        companyId,
        versionId,
        sequenceKey: "POS",
      });
    }
    await assertUniqueSnapshotPositionCode(tx, {
      companyId,
      versionId,
      positionCode,
    });

    if (!input.title || !String(input.title).trim()) {
      throw createError("عنوان پست الزامی است", 400, "DRAFT_INVALID_POSITION_TITLE");
    }

    const row = await tx.orgStructureVersionPosition.create({
      data: {
        id: randomUUID(),
        versionId,
        companyId,
        entityId,
        departmentEntityId: input.departmentEntityId ?? null,
        departmentName,
        title: normalizeText(input.title),
        positionCode,
        purpose: normalizeNullableText(input.purpose),
        description: normalizeNullableText(input.description),
        positionType: input.positionType ?? null,
        managementLevel: input.managementLevel ?? null,
        capacity: Number.isFinite(Number(input.capacity)) ? Number(input.capacity) : 1,
        isManagerial: input.isManagerial === true,
        status: input.status ?? "ACTIVE",
        responsibilities: input.responsibilities ?? [],
        authorities: input.authorities ?? [],
        conditions: input.conditions ?? [],
      },
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_POSITION_CREATED",
      versionId,
      entityId,
      newValues: { entityId, title: row.title, positionCode: row.positionCode },
    });

    return mapPositionRowToContent(row);
  });

export const updateDraftPosition = async (
  prisma,
  { companyId, versionId, entityId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await loadSnapshotPosition(tx, { companyId, versionId, entityId });

    if (input.departmentEntityId !== undefined && input.departmentEntityId != null) {
      await loadSnapshotDepartment(tx, {
        companyId,
        versionId,
        entityId: input.departmentEntityId,
      });
    }

    const positionCode =
      input.positionCode !== undefined
        ? normalizeNullableText(input.positionCode)
        : current.positionCode;
    if (positionCode && positionCode !== current.positionCode) {
      await assertUniqueSnapshotPositionCode(tx, {
        companyId,
        versionId,
        positionCode,
        exceptEntityId: entityId,
      });
    }

    let departmentName = current.departmentName;
    const departmentEntityId =
      input.departmentEntityId !== undefined
        ? input.departmentEntityId
        : current.departmentEntityId;
    if (input.departmentEntityId !== undefined) {
      if (departmentEntityId == null) {
        departmentName = null;
      } else {
        const dept = await loadSnapshotDepartment(tx, {
          companyId,
          versionId,
          entityId: departmentEntityId,
        });
        departmentName = dept.name;
      }
    }

    if (input.status === "INACTIVE" && current.status !== "INACTIVE") {
      await assertDraftPositionDeactivatable(tx, { companyId, versionId, entityId });
    }

    const data = {
      ...(input.title !== undefined ? { title: normalizeText(input.title) } : {}),
      ...(input.positionCode !== undefined ? { positionCode } : {}),
      ...(input.departmentEntityId !== undefined ? { departmentEntityId, departmentName } : {}),
      ...(input.purpose !== undefined ? { purpose: normalizeNullableText(input.purpose) } : {}),
      ...(input.description !== undefined
        ? { description: normalizeNullableText(input.description) }
        : {}),
      ...(input.positionType !== undefined ? { positionType: input.positionType } : {}),
      ...(input.managementLevel !== undefined ? { managementLevel: input.managementLevel } : {}),
      ...(input.capacity !== undefined ? { capacity: Number(input.capacity) } : {}),
      ...(input.isManagerial !== undefined ? { isManagerial: input.isManagerial === true } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.responsibilities !== undefined ? { responsibilities: input.responsibilities } : {}),
      ...(input.authorities !== undefined ? { authorities: input.authorities } : {}),
      ...(input.conditions !== undefined ? { conditions: input.conditions } : {}),
    };

    const updated = await tx.orgStructureVersionPosition.update({
      where: { id: current.id },
      data,
    });

    if (input.title !== undefined) {
      await tx.orgStructureVersionPositionRelation.updateMany({
        where: {
          versionId,
          companyId,
          parentPositionEntityId: entityId,
        },
        data: { parentPositionTitle: updated.title },
      });
      await tx.orgStructureVersionPositionRelation.updateMany({
        where: {
          versionId,
          companyId,
          childPositionEntityId: entityId,
        },
        data: { childPositionTitle: updated.title },
      });
    }

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_POSITION_UPDATED",
      versionId,
      entityId,
      newValues: data,
    });

    return mapPositionRowToContent(updated);
  });

export const moveDraftPosition = async (
  prisma,
  { companyId, versionId, entityId, actorUserId, departmentEntityId },
) =>
  updateDraftPosition(prisma, {
    companyId,
    versionId,
    entityId,
    actorUserId,
    input: { departmentEntityId: departmentEntityId ?? null },
  });

export const deleteDraftPosition = async (
  prisma,
  { companyId, versionId, entityId, actorUserId },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await loadSnapshotPosition(tx, { companyId, versionId, entityId });

    await removePositionFromDraftSnapshot(tx, {
      companyId,
      versionId,
      positionEntityIds: [entityId],
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_POSITION_DELETED",
      versionId,
      entityId,
      oldValues: { title: current.title, positionCode: current.positionCode },
    });

    return { deleted: true, entityId };
  });

export const replaceDraftPositionRelations = async (
  prisma,
  { companyId, versionId, actorUserId, relations },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });

    const normalized = normalizeIncomingDraftPositionRelations(relations);

    const positions = await tx.orgStructureVersionPosition.findMany({
      where: { versionId, companyId },
      select: { entityId: true, title: true },
    });
    const positionById = new Map(positions.map((row) => [row.entityId, row]));

    const startDate = parseDate(calendarTodayIso());
    const rows = [];

    for (const rel of normalized) {
      const parent = positionById.get(rel.parentPositionEntityId);
      const child = positionById.get(rel.childPositionEntityId);
      if (!parent || !child) {
        throw createError(
          "رابطه پست به شناسهٔ ناموجود در Snapshot این نسخه اشاره می‌کند",
          400,
          "DRAFT_POSITION_RELATION_UNKNOWN_POSITION",
        );
      }
      rows.push({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: rel.entityId ?? randomUUID(),
        parentPositionEntityId: rel.parentPositionEntityId,
        childPositionEntityId: rel.childPositionEntityId,
        parentPositionTitle: parent.title,
        childPositionTitle: child.title,
        relationType: "MANAGERIAL",
        isPrimary: true,
        startDate: rel.startDate ? parseDate(rel.startDate) : startDate,
        endDate: rel.endDate ? parseDate(rel.endDate) : null,
        status: rel.status ?? "ACTIVE",
      });
    }

    validateDraftPositionRelationRows(rows, { asOfDate: startDate });

    await tx.orgStructureVersionPositionRelation.deleteMany({
      where: { versionId, companyId },
    });

    if (rows.length > 0) {
      await tx.orgStructureVersionPositionRelation.createMany({ data: rows });
    }

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_POSITION_RELATIONS_REPLACED",
      versionId,
      newValues: { relationCount: rows.length },
    });

    return {
      relationCount: rows.length,
      positionRelations: rows.map((row) => ({
        entityId: row.entityId,
        parentPositionEntityId: row.parentPositionEntityId,
        childPositionEntityId: row.childPositionEntityId,
        parentPositionTitle: row.parentPositionTitle,
        childPositionTitle: row.childPositionTitle,
        relationType: row.relationType,
        isPrimary: row.isPrimary,
        startDate: row.startDate.toISOString().slice(0, 10),
        endDate: row.endDate ? row.endDate.toISOString().slice(0, 10) : null,
        status: row.status,
      })),
    };
  });

const emptySnapshotPayload = () => ({
  orgLevels: [],
  departments: [],
  positions: [],
  positionRelations: [],
  jobFamilies: [],
  jobLevels: [],
  jobs: [],
  positionJobLinks: [],
  employeePositionAssignments: [],
  employeeJobAssignments: [],
});

const repairDraftStructureFromLiveIfMissing = async (tx, { companyId, versionId }) => {
  const version = await tx.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: { captureAsOfDate: true, source: true },
  });
  if (!version) {
    return;
  }

  const departmentCount = await tx.orgStructureVersionDepartment.count({
    where: { companyId, versionId },
  });
  const positionCount = await tx.orgStructureVersionPosition.count({
    where: { companyId, versionId },
  });
  const jobCount = await tx.orgStructureVersionJob.count({
    where: { companyId, versionId },
  });
  const structureMissing =
    departmentCount === 0 && positionCount === 0 && jobCount === 0;
  if (!structureMissing) {
    return;
  }

  const [positionRelationCount, positionAssignmentCount, jobAssignmentCount] =
    await Promise.all([
      tx.orgStructureVersionPositionRelation.count({ where: { companyId, versionId } }),
      tx.orgStructureVersionEmployeePositionAssignment.count({
        where: { companyId, versionId },
      }),
      tx.orgStructureVersionEmployeeJobAssignment.count({
        where: { companyId, versionId },
      }),
    ]);

  const shouldRepairFromLive =
    version.source === "LIVE_STRUCTURE" ||
    positionRelationCount > 0 ||
    positionAssignmentCount > 0 ||
    jobAssignmentCount > 0;

  if (!shouldRepairFromLive) {
    return;
  }

  const captured = await captureLiveStructureWithoutAssignments(tx, {
    companyId,
    asOfDate: version.captureAsOfDate ?? new Date(),
  });
  const base = emptySnapshotPayload();

  if (captured.departments.length > 0) {
    await appendOrgStructureSnapshotPartial(tx, {
      companyId,
      versionId,
      payload: { ...base, departments: captured.departments },
    });
  }
  if (captured.positions.length > 0) {
    await appendOrgStructureSnapshotPartial(tx, {
      companyId,
      versionId,
      payload: { ...base, positions: captured.positions },
    });
  }
  if (captured.positionRelations.length > 0) {
    await appendOrgStructureSnapshotPartial(tx, {
      companyId,
      versionId,
      payload: { ...base, positionRelations: captured.positionRelations },
    });
  }
  if (captured.jobs.length > 0) {
    await appendOrgStructureSnapshotPartial(tx, {
      companyId,
      versionId,
      payload: { ...base, jobs: captured.jobs },
    });
  }
  if (captured.positionJobLinks.length > 0) {
    await appendOrgStructureSnapshotPartial(tx, {
      companyId,
      versionId,
      payload: { ...base, positionJobLinks: captured.positionJobLinks },
    });
  }
};

/** در BLANK، ردیف‌های کاتالوگ که entityIdشان همان Live است (کپی اشتباه قبلی) حذف می‌شوند. */
const purgeLiveCopiedCatalogFromBlankDraft = async (tx, { companyId, versionId }) => {
  const version = await tx.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: { source: true },
  });
  if (!version || version.source !== "BLANK") {
    return;
  }

  const [liveLevelIds, liveFamilyIds, liveJobLevelIds] = await Promise.all([
    tx.departmentOrganizationalLevel
      .findMany({ where: { companyId }, select: { id: true } })
      .then((rows) => new Set(rows.map((row) => row.id))),
    tx.jobFamily
      .findMany({ where: { companyId }, select: { id: true } })
      .then((rows) => new Set(rows.map((row) => row.id))),
    tx.jobLevel
      .findMany({ where: { companyId }, select: { id: true } })
      .then((rows) => new Set(rows.map((row) => row.id))),
  ]);

  const [draftLevels, draftFamilies, draftJobLevels] = await Promise.all([
    tx.orgStructureVersionOrgLevel.findMany({
      where: { companyId, versionId },
      select: { id: true, entityId: true },
    }),
    tx.orgStructureVersionJobFamily.findMany({
      where: { companyId, versionId },
      select: { id: true, entityId: true },
    }),
    tx.orgStructureVersionJobLevel.findMany({
      where: { companyId, versionId },
      select: { id: true, entityId: true },
    }),
  ]);

  const levelIds = draftLevels.filter((row) => liveLevelIds.has(row.entityId)).map((row) => row.id);
  if (levelIds.length > 0) {
    await tx.orgStructureVersionOrgLevel.deleteMany({ where: { id: { in: levelIds } } });
  }

  const familyIds = draftFamilies
    .filter((row) => liveFamilyIds.has(row.entityId))
    .map((row) => row.id);
  if (familyIds.length > 0) {
    await tx.orgStructureVersionJobFamily.deleteMany({ where: { id: { in: familyIds } } });
  }

  const jobLevelRowIds = draftJobLevels
    .filter((row) => liveJobLevelIds.has(row.entityId))
    .map((row) => row.id);
  if (jobLevelRowIds.length > 0) {
    await tx.orgStructureVersionJobLevel.deleteMany({ where: { id: { in: jobLevelRowIds } } });
  }
};

const ensureDraftLiveCatalogSeededIfEmpty = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });

    const version = await tx.orgStructureVersion.findFirst({
      where: { id: versionId, companyId },
      select: { source: true },
    });
    if (!version) {
      return;
    }

    const isBlankDraft = version.source === "BLANK";

    if (isBlankDraft) {
      await purgeLiveCopiedCatalogFromBlankDraft(tx, { companyId, versionId });
      return;
    }

    const orgLevelCount = await tx.orgStructureVersionOrgLevel.count({
      where: { companyId, versionId },
    });
    if (orgLevelCount === 0) {
      const orgLevels = await loadLiveOrgLevelsForSnapshot(tx, companyId);
      await insertSnapshotOrgLevels(tx, { companyId, versionId, orgLevels });
    }

    const jobFamilyCount = await tx.orgStructureVersionJobFamily.count({
      where: { companyId, versionId },
    });
    if (jobFamilyCount === 0) {
      const jobFamilies = await loadLiveJobFamiliesForSnapshot(tx, companyId);
      await insertSnapshotJobFamilies(tx, { companyId, versionId, jobFamilies });
    }

    const jobLevelCount = await tx.orgStructureVersionJobLevel.count({
      where: { companyId, versionId },
    });
    if (jobLevelCount === 0) {
      const jobLevels = await loadLiveJobLevelsForSnapshot(tx, companyId);
      await insertSnapshotJobLevels(tx, { companyId, versionId, jobLevels });
    }

    await repairDraftStructureFromLiveIfMissing(tx, { companyId, versionId });
  });
};

export const listDraftEditableContent = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionCreate(prisma, actorUserId, companyId);
  const version = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: { id: true, status: true, source: true },
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }
  await ensureDraftLiveCatalogSeededIfEmpty(prisma, { companyId, versionId, actorUserId });
  return getOrgStructureVersionContent(prisma, { companyId, versionId, actorUserId });
};

// --- Jobs / links (Snapshot) ---

const mapJobFamilyRow = (row) => ({
  entityId: row.entityId,
  parentEntityId: row.parentEntityId,
  name: row.name,
  code: row.code,
  description: row.description,
  status: row.status,
});

const mapJobRow = (row) => ({
  entityId: row.entityId,
  jobFamilyEntityId: row.jobFamilyEntityId,
  jobFamilyName: row.jobFamilyName,
  jobLevelEntityId: row.jobLevelEntityId,
  jobLevelName: row.jobLevelName,
  parentJobEntityId: row.parentJobEntityId,
  title: row.title,
  code: row.code,
  purpose: row.purpose,
  supplementaryDescription: row.supplementaryDescription,
  qualificationConditions: row.qualificationConditions,
  status: row.status,
});

export const createDraftJobFamily = async (
  prisma,
  { companyId, versionId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const entityId = randomUUID();
    await assertDraftJobFamilyParentInVersion(tx, {
      companyId,
      versionId,
      familyEntityId: entityId,
      parentEntityId: input.parentEntityId ?? null,
    });
    await assertNoDraftJobFamilyHierarchyCycle(tx, {
      companyId,
      versionId,
      mutate: (families) => [
        ...families,
        {
          entityId,
          parentEntityId: input.parentEntityId ?? null,
          name: normalizeText(input.name),
        },
      ],
    });
    const row = await tx.orgStructureVersionJobFamily.create({
      data: {
        id: randomUUID(),
        versionId,
        companyId,
        entityId,
        parentEntityId: input.parentEntityId ?? null,
        name: normalizeText(input.name),
        code: normalizeNullableText(input.code),
        description: normalizeNullableText(input.description),
        status: input.status ?? "ACTIVE",
      },
    });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_JOB_FAMILY_CREATED",
      versionId,
      entityId,
      newValues: { name: row.name },
    });
    return mapJobFamilyRow(row);
  });

export const createDraftJobLevel = async (
  prisma,
  { companyId, versionId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const entityId = randomUUID();
    const row = await tx.orgStructureVersionJobLevel.create({
      data: {
        id: randomUUID(),
        versionId,
        companyId,
        entityId,
        name: normalizeText(input.name),
        code: normalizeNullableText(input.code),
        rank: Number(input.rank),
        description: normalizeNullableText(input.description),
      },
    });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_JOB_LEVEL_CREATED",
      versionId,
      entityId,
      newValues: { name: row.name },
    });
    return {
      entityId: row.entityId,
      name: row.name,
      code: row.code,
      rank: row.rank,
      description: row.description,
    };
  });

export const createDraftJob = async (
  prisma,
  { companyId, versionId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const entityId = randomUUID();

    let jobFamilyName = null;
    let jobLevelName = null;
    if (input.jobFamilyEntityId) {
      const family = await tx.orgStructureVersionJobFamily.findFirst({
        where: { versionId, companyId, entityId: input.jobFamilyEntityId },
      });
      if (!family) {
        throw createError("خانواده شغلی در نسخه پیدا نشد", 400, "DRAFT_JOB_FAMILY_NOT_FOUND");
      }
      jobFamilyName = family.name;
    }
    if (input.jobLevelEntityId) {
      const level = await tx.orgStructureVersionJobLevel.findFirst({
        where: { versionId, companyId, entityId: input.jobLevelEntityId },
      });
      if (!level) {
        throw createError("رده شغلی در نسخه پیدا نشد", 400, "DRAFT_JOB_LEVEL_NOT_FOUND");
      }
      jobLevelName = level.name;
    }

    await assertDraftJobParentInVersion(tx, {
      companyId,
      versionId,
      jobEntityId: entityId,
      parentJobEntityId: input.parentJobEntityId ?? null,
    });
    await assertNoDraftJobHierarchyCycle(tx, {
      companyId,
      versionId,
      mutate: (jobs) => [
        ...jobs,
        {
          entityId,
          parentJobEntityId: input.parentJobEntityId ?? null,
          title: normalizeText(input.title),
        },
      ],
    });

    let code =
      input.code === undefined ? undefined : normalizeNullableText(input.code);
    if (!code) {
      code = await allocateDraftVersionCode(tx, {
        companyId,
        versionId,
        sequenceKey: "JOB",
      });
    }

    const row = await tx.orgStructureVersionJob.create({
      data: {
        id: randomUUID(),
        versionId,
        companyId,
        entityId,
        jobFamilyEntityId: input.jobFamilyEntityId ?? null,
        jobFamilyName,
        jobLevelEntityId: input.jobLevelEntityId ?? null,
        jobLevelName,
        parentJobEntityId: input.parentJobEntityId ?? null,
        title: normalizeText(input.title),
        code,
        purpose: normalizeNullableText(input.purpose),
        supplementaryDescription: normalizeNullableText(input.supplementaryDescription),
        qualificationConditions: normalizeNullableText(input.qualificationConditions),
        status: input.status ?? "ACTIVE",
      },
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_JOB_CREATED",
      versionId,
      entityId,
      newValues: { title: row.title, code: row.code },
    });

    return mapJobRow(row);
  });

export const updateDraftJob = async (
  prisma,
  { companyId, versionId, entityId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await tx.orgStructureVersionJob.findFirst({
      where: { versionId, companyId, entityId },
    });
    if (!current) {
      throw createError("شغل در نسخه پیدا نشد", 404, "DRAFT_JOB_NOT_FOUND");
    }

    const parentJobEntityId =
      input.parentJobEntityId !== undefined
        ? input.parentJobEntityId
        : current.parentJobEntityId;
    const nextStatus = input.status !== undefined ? input.status : current.status;

    if (input.parentJobEntityId !== undefined) {
      await assertDraftJobParentInVersion(tx, {
        companyId,
        versionId,
        jobEntityId: entityId,
        parentJobEntityId,
      });
      await assertNoDraftJobHierarchyCycle(tx, {
        companyId,
        versionId,
        mutate: (jobs) =>
          jobs.map((row) =>
            row.entityId === entityId
              ? { ...row, parentJobEntityId: parentJobEntityId ?? null }
              : row,
          ),
      });
    }

    if (nextStatus === "ACTIVE" && (input.status === "ACTIVE" || input.parentJobEntityId !== undefined)) {
      await assertDraftJobParentChainActive(tx, {
        companyId,
        versionId,
        jobEntityId: entityId,
        parentJobEntityId: parentJobEntityId ?? null,
      });
    }

    if (input.status === "INACTIVE" && current.status !== "INACTIVE") {
      await assertDraftJobDeactivatable(tx, { companyId, versionId, entityId });
    }

    let jobFamilyName = current.jobFamilyName;
    let jobLevelName = current.jobLevelName;
    const jobFamilyEntityId =
      input.jobFamilyEntityId !== undefined
        ? input.jobFamilyEntityId
        : current.jobFamilyEntityId;
    if (input.jobFamilyEntityId !== undefined) {
      if (jobFamilyEntityId == null) {
        jobFamilyName = null;
      } else {
        const family = await tx.orgStructureVersionJobFamily.findFirst({
          where: { versionId, companyId, entityId: jobFamilyEntityId },
        });
        if (!family) {
          throw createError("خانواده شغلی در نسخه پیدا نشد", 400, "DRAFT_JOB_FAMILY_NOT_FOUND");
        }
        jobFamilyName = family.name;
      }
    }

    const jobLevelEntityId =
      input.jobLevelEntityId !== undefined ? input.jobLevelEntityId : current.jobLevelEntityId;
    if (input.jobLevelEntityId !== undefined) {
      if (jobLevelEntityId == null) {
        jobLevelName = null;
      } else {
        const level = await tx.orgStructureVersionJobLevel.findFirst({
          where: { versionId, companyId, entityId: jobLevelEntityId },
        });
        if (!level) {
          throw createError("رده شغلی در نسخه پیدا نشد", 400, "DRAFT_JOB_LEVEL_NOT_FOUND");
        }
        jobLevelName = level.name;
      }
    }

    const data = {
      ...(input.title !== undefined ? { title: normalizeText(input.title) } : {}),
      ...(input.code !== undefined ? { code: normalizeNullableText(input.code) } : {}),
      ...(input.purpose !== undefined ? { purpose: normalizeNullableText(input.purpose) } : {}),
      ...(input.supplementaryDescription !== undefined
        ? { supplementaryDescription: normalizeNullableText(input.supplementaryDescription) }
        : {}),
      ...(input.qualificationConditions !== undefined
        ? { qualificationConditions: normalizeNullableText(input.qualificationConditions) }
        : {}),
      ...(input.jobFamilyEntityId !== undefined
        ? { jobFamilyEntityId, jobFamilyName }
        : {}),
      ...(input.jobLevelEntityId !== undefined ? { jobLevelEntityId, jobLevelName } : {}),
      ...(input.parentJobEntityId !== undefined ? { parentJobEntityId } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    };

    const updated = await tx.orgStructureVersionJob.update({
      where: { id: current.id },
      data,
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_JOB_UPDATED",
      versionId,
      entityId,
      newValues: data,
    });

    return mapJobRow(updated);
  });

export const upsertDraftPositionJobLink = async (
  prisma,
  { companyId, versionId, actorUserId, positionEntityId, jobEntityId, validFrom, validTo },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const position = await loadSnapshotPosition(tx, { companyId, versionId, entityId: positionEntityId });
    const job = await tx.orgStructureVersionJob.findFirst({
      where: { versionId, companyId, entityId: jobEntityId },
    });
    if (!job) {
      throw createError("شغل در نسخه پیدا نشد", 400, "DRAFT_JOB_NOT_FOUND");
    }

    const existing = await tx.orgStructureVersionPositionJobLink.findFirst({
      where: { versionId, companyId, positionEntityId, jobEntityId },
    });

    const data = {
      positionTitle: position.title,
      jobTitle: job.title,
      validFrom: parseDate(validFrom ?? calendarTodayIso()),
      validTo: validTo ? parseDate(validTo) : null,
      employeeCountAtCapture: 0,
    };

    if (existing) {
      const updated = await tx.orgStructureVersionPositionJobLink.update({
        where: { id: existing.id },
        data,
      });
      return {
        positionEntityId,
        jobEntityId,
        positionTitle: updated.positionTitle,
        jobTitle: updated.jobTitle,
        validFrom: updated.validFrom.toISOString().slice(0, 10),
        validTo: updated.validTo ? updated.validTo.toISOString().slice(0, 10) : null,
      };
    }

    const created = await tx.orgStructureVersionPositionJobLink.create({
      data: {
        id: randomUUID(),
        versionId,
        companyId,
        ...data,
        positionEntityId,
        jobEntityId,
      },
    });

    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_POSITION_JOB_LINK_UPSERTED",
      versionId,
      entityId: positionEntityId,
      newValues: { jobEntityId },
    });

    return {
      positionEntityId,
      jobEntityId,
      positionTitle: created.positionTitle,
      jobTitle: created.jobTitle,
      validFrom: created.validFrom.toISOString().slice(0, 10),
      validTo: created.validTo ? created.validTo.toISOString().slice(0, 10) : null,
    };
  });

export const deleteDraftPositionJobLink = async (
  prisma,
  { companyId, versionId, actorUserId, positionEntityId, jobEntityId },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const deleted = await tx.orgStructureVersionPositionJobLink.deleteMany({
      where: { versionId, companyId, positionEntityId, jobEntityId },
    });
    if (deleted.count === 0) {
      throw createError("پیوند پست–شغل در نسخه پیدا نشد", 404, "DRAFT_POSITION_JOB_LINK_NOT_FOUND");
    }
    return { deleted: true, positionEntityId, jobEntityId };
  });

export const deleteDraftJobFamily = async (
  prisma,
  { companyId, versionId, entityId, actorUserId },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await tx.orgStructureVersionJobFamily.findFirst({
      where: { versionId, companyId, entityId },
    });
    if (!current) {
      throw createError("خانواده شغلی در نسخه پیدا نشد", 404, "DRAFT_JOB_FAMILY_NOT_FOUND");
    }
    await assertDraftJobFamilyDeletable(tx, { companyId, versionId, entityId });
    await tx.orgStructureVersionJobFamily.delete({ where: { id: current.id } });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_JOB_FAMILY_DELETED",
      versionId,
      entityId,
      oldValues: { name: current.name },
    });
    return { deleted: true, entityId };
  });

export const deleteDraftJobLevel = async (
  prisma,
  { companyId, versionId, entityId, actorUserId },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await tx.orgStructureVersionJobLevel.findFirst({
      where: { versionId, companyId, entityId },
    });
    if (!current) {
      throw createError("رده شغلی در نسخه پیدا نشد", 404, "DRAFT_JOB_LEVEL_NOT_FOUND");
    }
    await assertDraftJobLevelDeletable(tx, { companyId, versionId, entityId });
    await tx.orgStructureVersionJobLevel.delete({ where: { id: current.id } });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_JOB_LEVEL_DELETED",
      versionId,
      entityId,
      oldValues: { name: current.name },
    });
    return { deleted: true, entityId };
  });

export const deleteDraftJob = async (
  prisma,
  { companyId, versionId, entityId, actorUserId },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await tx.orgStructureVersionJob.findFirst({
      where: { versionId, companyId, entityId },
    });
    if (!current) {
      throw createError("شغل در نسخه پیدا نشد", 404, "DRAFT_JOB_NOT_FOUND");
    }
    await assertDraftJobDeletable(tx, { companyId, versionId, entityId });
    await tx.orgStructureVersionEmployeeJobAssignment.deleteMany({
      where: { versionId, companyId, jobEntityId: entityId },
    });
    await tx.orgStructureVersionJob.delete({ where: { id: current.id } });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_JOB_DELETED",
      versionId,
      entityId,
      oldValues: { title: current.title, code: current.code },
    });
    return { deleted: true, entityId };
  });

const findAvailableDraftOrgLevelRank = async (tx, { companyId, versionId, preferredRank }) => {
  let rank = preferredRank;
  while (
    await tx.orgStructureVersionOrgLevel.findFirst({
      where: { companyId, versionId, rank },
      select: { id: true },
    })
  ) {
    rank += 1;
  }
  return rank;
};

const mapDraftOrgLevelRow = (row) => ({
  entityId: row.entityId,
  id: row.entityId,
  name: row.name,
  code: row.code,
  rank: row.rank,
  description: row.description,
  isActive: row.isActive,
});

export const createDraftOrgLevel = async (
  prisma,
  { companyId, versionId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const name = normalizeText(input.name);
    if (!name) {
      throw createError("نام رده سازمانی الزامی است", 400, "INVALID_LEVEL_NAME");
    }
    const preferredRank = Number(input.rank);
    if (!Number.isInteger(preferredRank) || preferredRank < 1) {
      throw createError("رتبه رده سازمانی باید عدد صحیح مثبت باشد", 400, "INVALID_LEVEL_RANK");
    }
    const rank = await findAvailableDraftOrgLevelRank(tx, {
      companyId,
      versionId,
      preferredRank,
    });
    const entityId = randomUUID();
    const code = await allocateDraftVersionCode(tx, {
      companyId,
      versionId,
      sequenceKey: "OL",
    });
    const row = await tx.orgStructureVersionOrgLevel.create({
      data: {
        id: randomUUID(),
        versionId,
        companyId,
        entityId,
        name,
        code,
        rank,
        description: normalizeNullableText(input.description),
        isActive: true,
      },
    });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_ORG_LEVEL_CREATED",
      versionId,
      entityId,
      newValues: { name: row.name, rank: row.rank },
    });
    return mapDraftOrgLevelRow(row);
  });

export const updateDraftOrgLevel = async (
  prisma,
  { companyId, versionId, entityId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await tx.orgStructureVersionOrgLevel.findFirst({
      where: { versionId, companyId, entityId },
    });
    if (!current) {
      throw createError("رده سازمانی در Snapshot نسخه پیدا نشد", 404, "DRAFT_ORG_LEVEL_NOT_FOUND");
    }
    const data = {};
    if (input.name !== undefined) {
      const name = normalizeText(input.name);
      if (!name) {
        throw createError("نام رده سازمانی الزامی است", 400, "INVALID_LEVEL_NAME");
      }
      data.name = name;
    }
    if (input.rank !== undefined) {
      const rank = Number(input.rank);
      if (!Number.isInteger(rank) || rank < 1) {
        throw createError("رتبه رده سازمانی باید عدد صحیح مثبت باشد", 400, "INVALID_LEVEL_RANK");
      }
      const rankTaken = await tx.orgStructureVersionOrgLevel.findFirst({
        where: { companyId, versionId, rank, NOT: { entityId } },
        select: { id: true },
      });
      if (rankTaken) {
        throw createError(
          "این رتبه در نسخه قبلاً استفاده شده است",
          409,
          "DRAFT_ORG_LEVEL_RANK_DUPLICATE",
        );
      }
      data.rank = rank;
    }
    const row = await tx.orgStructureVersionOrgLevel.update({
      where: { id: current.id },
      data,
    });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_ORG_LEVEL_UPDATED",
      versionId,
      entityId,
      newValues: data,
    });
    return mapDraftOrgLevelRow(row);
  });

export const deleteDraftOrgLevel = async (
  prisma,
  { companyId, versionId, entityId, actorUserId },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await tx.orgStructureVersionOrgLevel.findFirst({
      where: { versionId, companyId, entityId },
    });
    if (!current) {
      throw createError("رده سازمانی در Snapshot نسخه پیدا نشد", 404, "DRAFT_ORG_LEVEL_NOT_FOUND");
    }
    const inUse = await tx.orgStructureVersionDepartment.findFirst({
      where: {
        versionId,
        companyId,
        organizationalLevelEntityId: entityId,
      },
      select: { entityId: true, name: true },
    });
    if (inUse) {
      throw createError(
        `این رده در واحد «${inUse.name}» استفاده شده و قابل حذف نیست`,
        409,
        "DRAFT_ORG_LEVEL_IN_USE",
      );
    }
    await tx.orgStructureVersionOrgLevel.delete({ where: { id: current.id } });
    await auditDraftMutation(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_ORG_LEVEL_DELETED",
      versionId,
      entityId,
      oldValues: { name: current.name },
    });
    return { deleted: true, entityId };
  });