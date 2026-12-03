import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import {
  isCompanyAdmin,
  userHasPermission,
} from "../rbac/rbac.service.js";

export { assertTenantCompanyGate } from "../goal-definitions/goal-definition.authorization.js";

export const DEPARTMENT_ACTIONS = {
  READ: "read",
  WRITE: "write",
  MANAGER_WRITE: "manager_write",
};

const hasDepartmentScope = async (tx, userId, companyId, departmentId) => {
  if (!departmentId) {
    return false;
  }
  const scope = await tx.userPositionScope.findFirst({
    where: {
      userId,
      companyId,
      departmentId,
      scopeType: "DEPARTMENT",
    },
    select: { id: true },
  });
  return Boolean(scope);
};

export const assertDepartmentActor = async (
  tx,
  { userId, companyId, departmentId = null, action },
) => {
  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }

  if (action === DEPARTMENT_ACTIONS.WRITE) {
    if (await userHasPermission(tx, userId, companyId, PERMISSIONS.DEPARTMENTS_WRITE)) {
      return;
    }
    throw createError(
      "فقط مدیر شرکت یا نقش دارای مجوز می‌تواند واحد سازمانی را ویرایش کند",
      403,
      "DEPARTMENT_WRITE_FORBIDDEN",
    );
  }

  if (action === DEPARTMENT_ACTIONS.MANAGER_WRITE) {
    if (await userHasPermission(tx, userId, companyId, PERMISSIONS.DEPARTMENTS_MANAGER)) {
      return;
    }
    throw createError(
      "مجوز تعیین پست مدیریتی واحد را ندارید",
      403,
      "DEPARTMENT_MANAGER_FORBIDDEN",
    );
  }

  if (await userHasPermission(tx, userId, companyId, PERMISSIONS.DEPARTMENTS_READ)) {
    return;
  }

  if (!departmentId) {
    throw createError(
      "دسترسی به فهرست واحد یا رده سازمانی برای شما مجاز نیست",
      403,
      "DEPARTMENT_READ_FORBIDDEN",
    );
  }

  const allowed = await hasDepartmentScope(tx, userId, companyId, departmentId);
  if (!allowed) {
    throw createError(
      "شما به این واحد سازمانی دسترسی ندارید",
      403,
      "DEPARTMENT_SCOPE_REQUIRED",
    );
  }
};