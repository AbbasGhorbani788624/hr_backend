import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "./permissions.catalog.js";
import { isCompanyAdmin, userHasPermission } from "./rbac.service.js";

export { assertTenantCompanyGate } from "../goal-definitions/goal-definition.authorization.js";

export const assertOrganizationPermission = async (
  tx,
  userId,
  companyId,
  permissionCode,
) => {
  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }
  if (permissionCode && (await userHasPermission(tx, userId, companyId, permissionCode))) {
    return;
  }
  throw createError("دسترسی به این عملیات مجاز نیست", 403, "FORBIDDEN");
};

export const ORG_READ_PERMISSIONS = [
  PERMISSIONS.COMPETENCIES_READ,
  PERMISSIONS.EMPLOYEES_READ,
  PERMISSIONS.POSITIONS_READ,
  PERMISSIONS.JOBS_READ,
  PERMISSIONS.COMPETENCY_CATEGORIES_READ,
  PERMISSIONS.COMPANY_PROFILE_READ,
  PERMISSIONS.POSITION_ASSIGNMENTS_READ,
];

export const hasAnyOrganizationRead = async (tx, userId, companyId) => {
  if (await isCompanyAdmin(tx, userId, companyId)) {
    return true;
  }
  for (const code of ORG_READ_PERMISSIONS) {
    if (await userHasPermission(tx, userId, companyId, code)) {
      return true;
    }
  }
  return false;
};