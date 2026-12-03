import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertTenantCompanyGate } from "../goal-definitions/goal-definition.authorization.js";
import {
  isCompanyAdmin,
  userHasPermission,
} from "../rbac/rbac.service.js";

export const EMPLOYEE_COMPETENCY_ACTIONS = {
  READ: "read",
  APPROVE: "approve",
  ASSESS: "assess",
};

export const assertEmployeeCompetencyActor = async (
  tx,
  { userId, companyId, action },
) => {
  await assertTenantCompanyGate(tx, userId, companyId);

  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }

  if (action === EMPLOYEE_COMPETENCY_ACTIONS.READ) {
    if (
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.EMPLOYEE_COMPETENCIES_READ,
      )) ||
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.GOALS_DEFINITIONS_READ,
      ))
    ) {
      return;
    }
  }

  if (action === EMPLOYEE_COMPETENCY_ACTIONS.APPROVE) {
    if (
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.EMPLOYEE_COMPETENCIES_APPROVE,
      )) ||
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.GOALS_DEFINITIONS_APPROVE,
      ))
    ) {
      return;
    }
  }

  if (action === EMPLOYEE_COMPETENCY_ACTIONS.ASSESS) {
    if (
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.EMPLOYEE_COMPETENCIES_APPROVE,
      )) ||
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.EMPLOYEES_WRITE,
      ))
    ) {
      return;
    }
  }

  throw createError("دسترسی به این عملیات مجاز نیست", 403, "FORBIDDEN");
};