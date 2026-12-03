import { createError } from "../../errors/error.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";

export const assertValidParentDepartment = async (
  tx,
  companyId,
  departmentId,
  parentId,
) => {
  if (parentId == null) {
    return;
  }

  if (parentId === departmentId) {
    throw createError(
      "واحد سازمانی نمی‌تواند والد خودش باشد",
      400,
      "DEPARTMENT_PARENT_SELF",
    );
  }

  const parent = await tx.department.findFirst({
    where: { id: parentId, companyId, status: "ACTIVE" },
    select: { id: true },
  });

  if (!parent) {
    throw createError(
      "واحد والد پیدا نشد یا غیرفعال است",
      400,
      "DEPARTMENT_PARENT_NOT_FOUND",
    );
  }
};

export const assertValidOrganizationalLevel = async (
  tx,
  companyId,
  organizationalLevelId,
) => {
  if (organizationalLevelId == null) {
    return;
  }

  const level = await tx.departmentOrganizationalLevel.findFirst({
    where: { id: organizationalLevelId, companyId, isActive: true },
    select: { id: true },
  });

  if (!level) {
    throw createError(
      "رده سازمانی پیدا نشد یا غیرفعال است",
      400,
      "ORGANIZATIONAL_LEVEL_NOT_FOUND",
    );
  }
};

export const assertValidManagerPosition = async (
  tx,
  companyId,
  departmentId,
  managerPositionId,
  { parentId = null } = {},
) => {
  if (managerPositionId == null) {
    return;
  }

  const position = await tx.position.findFirst({
    where: { id: managerPositionId, companyId, status: "ACTIVE" },
    select: { id: true, departmentId: true },
  });

  if (!position) {
    throw createError(
      "پست مدیریتی پیدا نشد یا غیرفعال است",
      400,
      "MANAGER_POSITION_NOT_FOUND",
    );
  }

  let effectiveParentId = parentId;
  if (departmentId && effectiveParentId == null) {
    const department = await tx.department.findFirst({
      where: { id: departmentId, companyId },
      select: { parentId: true },
    });
    effectiveParentId = department?.parentId ?? null;
  }

  const parent = effectiveParentId
    ? await tx.department.findFirst({
        where: { id: effectiveParentId, companyId },
        select: { managerPositionId: true },
      })
    : null;

  const inSameDepartment =
    departmentId != null && position.departmentId === departmentId;
  const isParentManagerSeat =
    parent?.managerPositionId != null &&
    parent.managerPositionId === managerPositionId;

  if (!inSameDepartment && !isParentManagerSeat) {
    throw createError(
      "پست مدیریتی باید متعلق به همین واحد یا پست مدیر واحد والد باشد",
      400,
      "MANAGER_POSITION_NOT_ALLOWED",
    );
  }
};

export const assertValidWorkDepartment = async (
  tx,
  companyId,
  workDepartmentId,
) => {
  if (workDepartmentId == null) {
    return;
  }

  const department = await tx.department.findFirst({
    where: { id: workDepartmentId, companyId, status: "ACTIVE" },
    select: { id: true },
  });

  if (!department) {
    throw createError(
      "واحد محل فعالیت پیدا نشد یا غیرفعال است",
      400,
      "WORK_DEPARTMENT_NOT_FOUND",
    );
  }
};

export const normalizeDepartmentInput = (input) => ({
  name: normalizeText(input.name),
  code: input.code == null ? null : normalizeText(input.code),
  description: normalizeNullableText(input.description),
  parentId: input.parentId ?? null,
  organizationalLevelId: input.organizationalLevelId ?? null,
  managerPositionId: input.managerPositionId ?? null,
  status: input.status ?? "ACTIVE",
});

export const normalizeLevelInput = (input) => ({
  name: normalizeText(input.name),
  code: normalizeText(input.code),
  rank: Number(input.rank),
  description: normalizeNullableText(input.description),
  isActive: input.isActive ?? true,
});