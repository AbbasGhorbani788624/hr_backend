import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import {
  isCompanyAdmin,
  userHasPermission,
} from "../rbac/rbac.service.js";
import { assertTenantCompanyGate } from "../goal-definitions/goal-definition.authorization.js";

const getActorEmployeeId = async (tx, userId, companyId) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: {
          employee: {
            select: { id: true, companyId: true },
          },
        },
      },
    },
  });
  const employee = user?.person?.employee ?? null;
  if (!employee || employee.companyId !== companyId) {
    return null;
  }
  return employee.id;
};

export const assertProfileResolutionActor = async (
  tx,
  { userId, companyId, employeeId },
) => {
  await assertTenantCompanyGate(tx, userId, companyId);

  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }

  if (
    (await userHasPermission(
      tx,
      userId,
      companyId,
      PERMISSIONS.GOALS_DEFINITIONS_READ,
    )) ||
    (await userHasPermission(
      tx,
      userId,
      companyId,
      PERMISSIONS.PROFILE_AI_COMPARE_READ,
    ))
  ) {
    return;
  }

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (actorEmployeeId === employeeId) {
    return;
  }

  throw createError(
    "دسترسی به برآیند پروفایل این کارمند مجاز نیست",
    403,
    "PROFILE_RESOLUTION_FORBIDDEN",
  );
};