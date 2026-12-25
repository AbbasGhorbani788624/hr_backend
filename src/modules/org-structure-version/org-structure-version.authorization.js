import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import {
  isCompanyAdmin,
  isSuperAdmin,
  userHasPermission,
} from "../rbac/rbac.service.js";
import {
  DEPARTMENT_ACTIONS,
  assertDepartmentActor,
} from "../departments/department.authorization.js";

const assertElevatedOrgVersion = async (
  tx,
  userId,
  companyId,
  permissionCode,
  message,
  code,
) => {
  if (await isSuperAdmin(tx, userId)) {
    return;
  }
  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }
  if (await userHasPermission(tx, userId, companyId, permissionCode)) {
    return;
  }
  throw createError(message, 403, code);
};

export const assertOrgStructureVersionCreate = async (tx, userId, companyId) => {
  await assertDepartmentActor(tx, {
    userId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });
};

export const assertOrgStructureVersionRead = async (tx, userId, companyId) => {
  await assertDepartmentActor(tx, {
    userId,
    companyId,
    action: DEPARTMENT_ACTIONS.READ,
  });
};

export const assertOrgStructureVersionApprove = async (tx, userId, companyId) =>
  assertElevatedOrgVersion(
    tx,
    userId,
    companyId,
    PERMISSIONS.ORG_STRUCTURE_VERSION_APPROVE,
    "مجوز تصویب نسخه ساختار سازمانی را ندارید",
    "ORG_STRUCTURE_VERSION_APPROVE_FORBIDDEN",
  );

export const assertOrgStructureVersionPublish = async (tx, userId, companyId) =>
  assertElevatedOrgVersion(
    tx,
    userId,
    companyId,
    PERMISSIONS.ORG_STRUCTURE_VERSION_PUBLISH,
    "مجوز انتشار نسخه ساختار سازمانی را ندارید",
    "ORG_STRUCTURE_VERSION_PUBLISH_FORBIDDEN",
  );

/** عملیاتی‌سازی — همان مجوز انتشار */
export const assertOrgStructureVersionActivate = assertOrgStructureVersionPublish;