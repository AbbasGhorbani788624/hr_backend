import { assertTenantCompanyGate as assertGoalTenantGate } from "../goal-definitions/goal-definition.authorization.js";
import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { createError } from "../../errors/error.js";

export const assertTenantCompanyGate = assertGoalTenantGate;

const getActorEmployeeId = async (tx, userId, companyId) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: {
          employee: { select: { id: true, companyId: true } },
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

/** Company-wide evaluation management: actual COMPANY_ADMIN of the company only. */
export const assertEvaluationCyclesRead = async (tx, userId, companyId) => {
  await assertCompanyAdmin(tx, userId, companyId);
};

export const assertEvaluationCyclesWrite = async (tx, userId, companyId) => {
  await assertCompanyAdmin(tx, userId, companyId);
};

export const assertEvaluationAssignmentsWrite = async (tx, userId, companyId) => {
  await assertCompanyAdmin(tx, userId, companyId);
};

export const assertEvaluationAssignmentsRead = async (tx, userId, companyId) => {
  await assertCompanyAdmin(tx, userId, companyId);
};

/**
 * Read a single assignment: company admin (all) or assigned evaluator/evaluatee only.
 * Delegated RBAC permissions do not grant company-wide assignment access.
 */
export const assertCanReadAssignment = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return;
  } catch {
    // party check
  }

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (!actorEmployeeId) {
    throw createError("دسترسی به این تخصیص مجاز نیست", 403, "FORBIDDEN");
  }

  if (
    assignment.evaluateeEmployeeId === actorEmployeeId ||
    assignment.evaluatorEmployeeId === actorEmployeeId
  ) {
    return;
  }

  throw createError("دسترسی به این تخصیص مجاز نیست", 403, "FORBIDDEN");
};

export const assertEvaluationTemplatesRead = async (tx, userId, companyId) => {
  await assertCompanyAdmin(tx, userId, companyId);
};

export const assertEvaluationTemplatesWrite = async (tx, userId, companyId) => {
  await assertCompanyAdmin(tx, userId, companyId);
};

export const canViewAssignmentAdminFormSnapshot = async (tx, userId, companyId) => {
  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return true;
  } catch {
    return false;
  }
};