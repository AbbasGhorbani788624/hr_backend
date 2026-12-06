import { createError } from "../../errors/error.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";

const resolveSelfEmployee = async (request) => {
  const employee = await getAuthenticatedEmployee(
    request.server.prisma,
    request.auth.userId,
  );
  return employee;
};

/** Org-managed job assignment mutations (not self-service). */
export const requireJobAssignmentWrite = async (request) => {
  const employee = await resolveSelfEmployee(request);
  await assertOrganizationPermission(
    request.server.prisma,
    request.auth.userId,
    employee.companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );
};

/** Org-managed position assignment mutations. */
export const requirePositionAssignmentWrite = async (request) => {
  const employee = await resolveSelfEmployee(request);
  await assertOrganizationPermission(
    request.server.prisma,
    request.auth.userId,
    employee.companyId,
    PERMISSIONS.POSITION_ASSIGNMENTS_WRITE,
  );
};

/**
 * Self-assessment and personal achievements live on PERSON profile sections only.
 * Job/Position EntityProfile expectations are org-owned and read-only here.
 */
export const forbidJobOrPositionProfileInput = async () => {
  throw createError(
    "ثبت دستاورد و خودارزیابی فقط در بخش «پروفایل شخص» انجام می‌شود. انتظارات شغل و پست سازمانی فقط خواندنی هستند.",
    403,
    "JOB_POSITION_PROFILE_INPUT_FORBIDDEN",
  );
};

export const forbidSelfPerformanceWrite = async () => {
  throw createError(
    "ثبت عملکرد شخصی مجاز نیست؛ اهداف عملکرد توسط مدیر سازمان تعریف می‌شوند.",
    403,
    "PERSONAL_PERFORMANCE_INPUT_FORBIDDEN",
  );
};