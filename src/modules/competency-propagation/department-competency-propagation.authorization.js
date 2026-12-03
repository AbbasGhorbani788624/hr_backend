import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertTenantCompanyGate } from "../goal-definitions/goal-definition.authorization.js";
import {
  isCompanyAdmin,
  userHasPermission,
} from "../rbac/rbac.service.js";

export const assertPropagationActor = async (
  tx,
  { userId, companyId, departmentId, action },
) => {
  await assertTenantCompanyGate(tx, userId, companyId);

  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }

  const permission =
    action === "write"
      ? PERMISSIONS.COMPETENCY_PROPAGATION_WRITE
      : PERMISSIONS.COMPETENCY_PROPAGATION_READ;

  if (await userHasPermission(tx, userId, companyId, permission)) {
    return;
  }

  throw createError(
    "دسترسی به تخصیص شایستگی واحد مجاز نیست",
    403,
    "COMPETENCY_PROPAGATION_FORBIDDEN",
  );
};