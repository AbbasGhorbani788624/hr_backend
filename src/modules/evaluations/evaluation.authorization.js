import { createError } from "../../errors/error.js";
import { assertTenantCompanyGate } from "../goal-definitions/goal-definition.authorization.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import {
  isCompanyAdmin,
  userHasPermission,
} from "../rbac/rbac.service.js";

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

export const assertEvaluationCycleWrite = async (tx, userId, companyId) => {
  await assertTenantCompanyGate(tx, userId, companyId);
  await assertOrganizationPermission(
    tx,
    userId,
    companyId,
    PERMISSIONS.EVALUATION_CYCLES_WRITE,
  );
};

export const assertEvaluationCycleRead = async (tx, userId, companyId) => {
  await assertTenantCompanyGate(tx, userId, companyId);
  await assertOrganizationPermission(
    tx,
    userId,
    companyId,
    PERMISSIONS.EVALUATION_CYCLES_READ,
  );
};

export const assertEvaluationAssignmentWrite = async (tx, userId, companyId) => {
  await assertTenantCompanyGate(tx, userId, companyId);
  await assertOrganizationPermission(
    tx,
    userId,
    companyId,
    PERMISSIONS.EVALUATION_ASSIGNMENTS_WRITE,
  );
};

export const assertEvaluationSnapshotCapture = async (tx, userId, companyId) => {
  await assertTenantCompanyGate(tx, userId, companyId);

  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }

  if (
    await userHasPermission(
      tx,
      userId,
      companyId,
      PERMISSIONS.EVALUATION_SNAPSHOT_CAPTURE,
    )
  ) {
    return;
  }

  throw createError(
    "ثبت Snapshot پروفایل ارزیابی مجاز نیست",
    403,
    "EVALUATION_SNAPSHOT_FORBIDDEN",
  );
};

export const assertEvaluationAssignmentReader = async (
  tx,
  { userId, companyId, assignment },
) => {
  await assertTenantCompanyGate(tx, userId, companyId);

  if (await isCompanyAdmin(tx, userId, companyId)) {
    return;
  }

  if (
    await userHasPermission(
      tx,
      userId,
      companyId,
      PERMISSIONS.EVALUATION_ASSIGNMENTS_READ,
    )
  ) {
    return;
  }

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (
    actorEmployeeId &&
    (actorEmployeeId === assignment.evaluatorEmployeeId ||
      actorEmployeeId === assignment.evaluateeEmployeeId)
  ) {
    return;
  }

  throw createError(
    "دسترسی به تخصیص ارزیابی این کارمند مجاز نیست",
    403,
    "EVALUATION_ASSIGNMENT_FORBIDDEN",
  );
};