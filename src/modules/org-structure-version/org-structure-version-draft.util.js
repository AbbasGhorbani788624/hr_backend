import { createError } from "../../errors/error.js";
import { assertOrgStructureVersionCreate } from "./org-structure-version.authorization.js";
import { assertOrgStructureVersionDraftEditable } from "./org-structure-version-lock.util.js";
import { detectDepartmentCycle } from "./org-structure-version-hierarchy-cycle.util.js";
import { isOrgStructureSnapshotOwnedPositionRelation } from "./org-structure-position-relation-snapshot.util.js";

export const requireEditableDraftVersion = async (
  tx,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionCreate(tx, actorUserId, companyId);

  const version = await tx.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: {
      id: true,
      companyId: true,
      status: true,
      title: true,
      versionNumber: true,
    },
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }
  assertOrgStructureVersionDraftEditable(version.status);
  return version;
};

export const loadSnapshotOrgLevel = async (tx, { companyId, versionId, entityId }) => {
  if (entityId == null) {
    return null;
  }
  const row = await tx.orgStructureVersionOrgLevel.findFirst({
    where: { versionId, companyId, entityId },
  });
  if (!row) {
    throw createError(
      "رده سازمانی در Snapshot این نسخه پیدا نشد",
      400,
      "DRAFT_ORG_LEVEL_NOT_IN_VERSION",
    );
  }
  return row;
};

export const loadSnapshotDepartment = async (
  tx,
  { companyId, versionId, entityId },
) => {
  const row = await tx.orgStructureVersionDepartment.findFirst({
    where: { versionId, companyId, entityId },
  });
  if (!row) {
    throw createError("واحد در Snapshot این نسخه پیدا نشد", 404, "DRAFT_DEPARTMENT_NOT_FOUND");
  }
  return row;
};

export const loadSnapshotPosition = async (tx, { companyId, versionId, entityId }) => {
  const row = await tx.orgStructureVersionPosition.findFirst({
    where: { versionId, companyId, entityId },
  });
  if (!row) {
    throw createError("پست در Snapshot این نسخه پیدا نشد", 404, "DRAFT_POSITION_NOT_FOUND");
  }
  return row;
};

export const assertDraftDepartmentParent = async (
  tx,
  { companyId, versionId, departmentEntityId, parentEntityId },
) => {
  if (parentEntityId == null) {
    return;
  }
  if (parentEntityId === departmentEntityId) {
    throw createError(
      "واحد سازمانی نمی‌تواند والد خودش باشد",
      400,
      "DRAFT_DEPARTMENT_PARENT_SELF",
    );
  }
  await loadSnapshotDepartment(tx, {
    companyId,
    versionId,
    entityId: parentEntityId,
  });
};

export const assertUniqueSnapshotDepartmentCode = async (
  tx,
  { companyId, versionId, code, exceptEntityId = null },
) => {
  if (!code) {
    return;
  }
  const existing = await tx.orgStructureVersionDepartment.findFirst({
    where: {
      versionId,
      companyId,
      code,
      ...(exceptEntityId ? { entityId: { not: exceptEntityId } } : {}),
    },
    select: { entityId: true, name: true },
  });
  if (existing) {
    throw createError(
      "کد واحد در این نسخه تکراری است",
      409,
      "DRAFT_DEPARTMENT_CODE_DUPLICATE",
      { conflictingEntityId: existing.entityId, name: existing.name },
    );
  }
};

export const assertUniqueSnapshotPositionCode = async (
  tx,
  { companyId, versionId, positionCode, exceptEntityId = null },
) => {
  if (!positionCode) {
    return;
  }
  const existing = await tx.orgStructureVersionPosition.findFirst({
    where: {
      versionId,
      companyId,
      positionCode,
      ...(exceptEntityId ? { entityId: { not: exceptEntityId } } : {}),
    },
    select: { entityId: true, title: true },
  });
  if (existing) {
    throw createError(
      "کد پست در این نسخه تکراری است",
      409,
      "DRAFT_POSITION_CODE_DUPLICATE",
      { conflictingEntityId: existing.entityId, title: existing.title },
    );
  }
};

export const assertNoDepartmentCycleAfterChange = async (
  tx,
  { companyId, versionId, mutate },
) => {
  const departments = await tx.orgStructureVersionDepartment.findMany({
    where: { versionId, companyId },
    select: {
      entityId: true,
      parentEntityId: true,
      name: true,
    },
  });
  const projected = mutate(departments);
  if (detectDepartmentCycle(projected)) {
    throw createError(
      "سلسله‌مراتب واحدها در نسخه دارای چرخه می‌شود",
      409,
      "DRAFT_DEPARTMENT_HIERARCHY_CYCLE",
    );
  }
};

export const clearOtherDraftSalesUnits = async (
  tx,
  { companyId, versionId, exceptDepartmentEntityId },
) => {
  await tx.orgStructureVersionDepartment.updateMany({
    where: {
      versionId,
      companyId,
      isSalesUnit: true,
      ...(exceptDepartmentEntityId
        ? { entityId: { not: exceptDepartmentEntityId } }
        : {}),
    },
    data: { isSalesUnit: false },
  });
};

export const mapDepartmentRowToContent = (row) => ({
  entityId: row.entityId,
  parentEntityId: row.parentEntityId,
  name: row.name,
  code: row.code,
  description: row.description,
  mission: row.mission,
  process: row.process,
  supplementaryDescription: row.supplementaryDescription,
  organizationalLevelEntityId: row.organizationalLevelEntityId,
  orgLevelName: row.orgLevelName,
  orgLevelCode: row.orgLevelCode,
  orgLevelRank: row.orgLevelRank,
  managerPositionEntityId: row.managerPositionEntityId,
  unitRole: row.unitRole,
  isSalesUnit: row.isSalesUnit,
  status: row.status,
});

export const mapPositionRowToContent = (row) => ({
  entityId: row.entityId,
  departmentEntityId: row.departmentEntityId,
  departmentName: row.departmentName,
  title: row.title,
  positionCode: row.positionCode,
  purpose: row.purpose,
  description: row.description,
  positionType: row.positionType,
  managementLevel: row.managementLevel,
  capacity: row.capacity,
  isManagerial: row.isManagerial,
  status: row.status,
  responsibilities: row.responsibilities,
  authorities: row.authorities,
  conditions: row.conditions,
});

export const assertDraftPositionRelationsPayload = (relations) => {
  for (const row of relations) {
    if (!isOrgStructureSnapshotOwnedPositionRelation(row)) {
      throw createError(
        "در Snapshot نسخه فقط روابط مدیریتی اصلی (MANAGERIAL + isPrimary) مجاز است؛ روابط گزارش‌دهی پشتیبانی نمی‌شوند.",
        400,
        "DRAFT_POSITION_RELATION_NOT_ALLOWED",
        {
          relationType: row.relationType,
          isPrimary: row.isPrimary,
        },
      );
    }
  }
};