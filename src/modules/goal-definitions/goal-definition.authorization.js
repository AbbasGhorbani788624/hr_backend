import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { resolveDepartmentManager } from "../departments/department-manager.resolver.js";
import { hasSubordinatesScopeForPosition } from "../positions/subordinates-scope.js";
import {
  positionPermissionCoversDepartmentProfile,
  positionPermissionCoversPositionProfile,
} from "../rbac/position-permission.authorization.js";
import {
  isCompanyAdmin,
  userHasPermission,
} from "../rbac/rbac.service.js";

export const GOAL_DEFINITION_ACTIONS = {
  READ: "read",
  WRITE: "write",
  APPROVE: "approve",
  DELETE: "delete",
  ALIGNMENT_WRITE: "alignment_write",
  LINK_OPERATIONAL: "link_operational",
};

const PROTECTED_DEFINITION_STATUSES = new Set(["ACTIVE", "PENDING_APPROVAL"]);

export const profileSelectForAuth = {
  id: true,
  companyId: true,
  contentSource: true,
  status: true,
  scope: true,
  departmentId: true,
  positionId: true,
  jobId: true,
  employeeId: true,
  sections: { select: { sectionType: true } },
};

const permissionForAction = (action) => {
  switch (action) {
    case GOAL_DEFINITION_ACTIONS.READ:
      return PERMISSIONS.GOALS_DEFINITIONS_READ;
    case GOAL_DEFINITION_ACTIONS.WRITE:
      return PERMISSIONS.GOALS_DEFINITIONS_WRITE;
    case GOAL_DEFINITION_ACTIONS.APPROVE:
      return PERMISSIONS.GOALS_DEFINITIONS_APPROVE;
    case GOAL_DEFINITION_ACTIONS.DELETE:
      return PERMISSIONS.GOALS_DEFINITIONS_DELETE;
    case GOAL_DEFINITION_ACTIONS.ALIGNMENT_WRITE:
      return PERMISSIONS.GOALS_DEFINITIONS_ALIGNMENT;
    case GOAL_DEFINITION_ACTIONS.LINK_OPERATIONAL:
      return PERMISSIONS.GOALS_DEFINITIONS_LINK_OPERATIONAL;
    default:
      return null;
  }
};

const scopePermission = (scope) => {
  switch (scope) {
    case "COMPANY":
      return PERMISSIONS.GOALS_DEFINITIONS_SCOPE_COMPANY;
    case "JOB":
      return PERMISSIONS.GOALS_DEFINITIONS_SCOPE_JOB;
    case "EMPLOYEE":
      return PERMISSIONS.GOALS_DEFINITIONS_SCOPE_EMPLOYEE;
    default:
      return null;
  }
};

const getActorEmployee = async (tx, userId, companyId) => {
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
  return employee;
};

const hasDepartmentScope = async (tx, userId, companyId, departmentId) => {
  if (!departmentId) return false;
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

const hasOwnPositionScope = async (tx, userId, companyId, positionId) => {
  if (!positionId) return false;
  const scope = await tx.userPositionScope.findFirst({
    where: {
      userId,
      companyId,
      positionId,
      scopeType: "OWN_POSITION",
    },
    select: { id: true },
  });
  return Boolean(scope);
};

const hasDepartmentScopeForPosition = async (tx, userId, companyId, positionId) => {
  const position = await tx.position.findFirst({
    where: { id: positionId, companyId },
    select: { departmentId: true },
  });
  if (!position?.departmentId) return false;
  return hasDepartmentScope(tx, userId, companyId, position.departmentId);
};

const hasScopePermission = async (tx, userId, companyId, profile, action) => {
  const base = permissionForAction(action);
  const scopeExtra = scopePermission(profile.scope);

  if (base && (await userHasPermission(tx, userId, companyId, base))) {
    return true;
  }

  if (scopeExtra && (await userHasPermission(tx, userId, companyId, scopeExtra))) {
    return true;
  }

  return false;
};

/**
 * Department goal write via UserPositionScope (§2.4 / text.txt Phase 5):
 * requires manager seat, ACTIVE assignee on manager post, actor = resolved manager,
 * and DEPARTMENT scope for that unit. Empty seat or vacant post → scope alone does not write.
 */
const canDepartmentScopedManagerWrite = async (
  tx,
  userId,
  companyId,
  departmentId,
) => {
  if (!departmentId) {
    return false;
  }
  if (!(await hasDepartmentScope(tx, userId, companyId, departmentId))) {
    return false;
  }

  const department = await tx.department.findFirst({
    where: { id: departmentId, companyId },
    select: { managerPositionId: true },
  });
  if (!department?.managerPositionId) {
    return false;
  }

  const resolved = await resolveDepartmentManager(tx, {
    companyId,
    departmentId,
    managerPositionId: department.managerPositionId,
  });
  if (!resolved.managerEmployee?.id) {
    return false;
  }

  const actorEmployee = await getActorEmployee(tx, userId, companyId);
  if (!actorEmployee || actorEmployee.id !== resolved.managerEmployee.id) {
    return false;
  }

  return true;
};

const canWriteScope = async (tx, userId, profile) => {
  if (await isCompanyAdmin(tx, userId, profile.companyId)) {
    return true;
  }

  if (profile.scope === "COMPANY") {
    return userHasPermission(
      tx,
      userId,
      profile.companyId,
      PERMISSIONS.GOALS_DEFINITIONS_SCOPE_COMPANY,
    );
  }

  if (profile.scope === "DEPARTMENT") {
    if (
      await hasScopePermission(
        tx,
        userId,
        profile.companyId,
        profile,
        GOAL_DEFINITION_ACTIONS.WRITE,
      )
    ) {
      return true;
    }
    if (
      await positionPermissionCoversDepartmentProfile(
        tx,
        profile.companyId,
        userId,
        profile.departmentId,
        PERMISSIONS.GOALS_DEFINITIONS_WRITE,
      )
    ) {
      return true;
    }
    return canDepartmentScopedManagerWrite(
      tx,
      userId,
      profile.companyId,
      profile.departmentId,
    );
  }

  if (profile.scope === "POSITION") {
    if (!profile.positionId) return false;
    return (
      (await hasScopePermission(tx, userId, profile.companyId, profile, GOAL_DEFINITION_ACTIONS.WRITE)) ||
      (await hasOwnPositionScope(tx, userId, profile.companyId, profile.positionId)) ||
      (await hasDepartmentScopeForPosition(tx, userId, profile.companyId, profile.positionId)) ||
      (await hasSubordinatesScopeForPosition(
        tx,
        userId,
        profile.companyId,
        profile.positionId,
      )) ||
      (await positionPermissionCoversPositionProfile(
        tx,
        profile.companyId,
        userId,
        profile.positionId,
        PERMISSIONS.GOALS_DEFINITIONS_WRITE,
      ))
    );
  }

  if (profile.scope === "JOB") {
    return hasScopePermission(
      tx,
      userId,
      profile.companyId,
      profile,
      GOAL_DEFINITION_ACTIONS.WRITE,
    );
  }

  if (profile.scope === "EMPLOYEE") {
    return hasScopePermission(
      tx,
      userId,
      profile.companyId,
      profile,
      GOAL_DEFINITION_ACTIONS.WRITE,
    );
  }

  return false;
};

const canReadScope = async (tx, userId, profile) => {
  if (await isCompanyAdmin(tx, userId, profile.companyId)) {
    return true;
  }

  if (await userHasPermission(tx, userId, profile.companyId, PERMISSIONS.GOALS_DEFINITIONS_READ)) {
    return true;
  }

  if (profile.scope === "DEPARTMENT" && profile.departmentId) {
    return hasDepartmentScope(tx, userId, profile.companyId, profile.departmentId);
  }

  if (profile.scope === "POSITION" && profile.positionId) {
    return (
      (await hasOwnPositionScope(tx, userId, profile.companyId, profile.positionId)) ||
      (await hasDepartmentScopeForPosition(tx, userId, profile.companyId, profile.positionId)) ||
      (await hasSubordinatesScopeForPosition(
        tx,
        userId,
        profile.companyId,
        profile.positionId,
      )) ||
      (await positionPermissionCoversPositionProfile(
        tx,
        profile.companyId,
        userId,
        profile.positionId,
        PERMISSIONS.GOALS_DEFINITIONS_READ,
      ))
    );
  }

  if (profile.scope === "EMPLOYEE" && profile.employeeId) {
    const actorEmployee = await getActorEmployee(tx, userId, profile.companyId);
    return actorEmployee?.id === profile.employeeId;
  }

  return false;
};

export const assertHasPerformanceSection = (profile) => {
  const hasPerformance = profile.sections?.some(
    (section) => section.sectionType === "PERFORMANCE",
  );
  if (!hasPerformance) {
    throw createError(
      "تعریف هدف فقط برای بخش عملکرد پروفایل مجاز است",
      409,
      "ENTITY_PROFILE_PERFORMANCE_SECTION_REQUIRED",
    );
  }
};

export const assertEmployeeAiDefinitionGuard = async (
  tx,
  userId,
  profile,
  definition,
  action,
) => {
  if (!definition || profile.scope !== "EMPLOYEE" || definition.source !== "AI") {
    return;
  }

  if (!PROTECTED_DEFINITION_STATUSES.has(definition.status)) {
    return;
  }

  if (action === GOAL_DEFINITION_ACTIONS.READ) {
    return;
  }

  const actorEmployee = await getActorEmployee(tx, userId, profile.companyId);
  if (actorEmployee?.id === profile.employeeId) {
    throw createError(
      "کارمند مجاز به ویرایش یا تأیید خروجی تأییدشده AI برای خود نیست",
      403,
      "EMPLOYEE_AI_GOAL_MUTATION_FORBIDDEN",
    );
  }
};

export const assertGoalDefinitionActor = async (
  tx,
  {
    userId,
    companyId,
    profile,
    definition = null,
    action,
  },
) => {
  if (!profile || profile.companyId !== companyId) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  if (action === GOAL_DEFINITION_ACTIONS.LINK_OPERATIONAL) {
    const linkPermission = permissionForAction(action);
    const allowed =
      (await isCompanyAdmin(tx, userId, companyId)) ||
      (linkPermission &&
        (await userHasPermission(tx, userId, companyId, linkPermission)));
    if (!allowed) {
      throw createError("دسترسی به این عملیات مجاز نیست", 403, "FORBIDDEN");
    }
    return;
  }

  let allowed = false;

  if (action === GOAL_DEFINITION_ACTIONS.READ) {
    allowed = await canReadScope(tx, userId, profile);
  } else if (
    action === GOAL_DEFINITION_ACTIONS.WRITE ||
    action === GOAL_DEFINITION_ACTIONS.DELETE
  ) {
    allowed = await canWriteScope(tx, userId, profile);
  } else if (action === GOAL_DEFINITION_ACTIONS.APPROVE) {
    allowed =
      (await isCompanyAdmin(tx, userId, companyId)) ||
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.GOALS_DEFINITIONS_APPROVE,
      )) ||
      (await canWriteScope(tx, userId, profile));
  } else if (action === GOAL_DEFINITION_ACTIONS.ALIGNMENT_WRITE) {
    allowed =
      (await isCompanyAdmin(tx, userId, companyId)) ||
      (await userHasPermission(
        tx,
        userId,
        companyId,
        PERMISSIONS.GOALS_DEFINITIONS_ALIGNMENT,
      )) ||
      (await canWriteScope(tx, userId, profile));
  }

  if (!allowed) {
    throw createError("دسترسی به این عملیات مجاز نیست", 403, "FORBIDDEN");
  }

  if (
    definition &&
    (action === GOAL_DEFINITION_ACTIONS.WRITE ||
      action === GOAL_DEFINITION_ACTIONS.DELETE ||
      action === GOAL_DEFINITION_ACTIONS.APPROVE)
  ) {
    await assertEmployeeAiDefinitionGuard(tx, userId, profile, definition, action);
  }

  if (
    profile.contentSource === "AI" &&
    action !== GOAL_DEFINITION_ACTIONS.READ &&
    action !== GOAL_DEFINITION_ACTIONS.LINK_OPERATIONAL
  ) {
    throw createError(
      "تغییر محتوای متعلق به هوش مصنوعی از مسیر مدیریتی مجاز نیست",
      403,
      "AI_PROFILE_MUTATION_FORBIDDEN",
    );
  }
};

export const assertEntityProfileCreateActor = async (
  tx,
  { userId, companyId, scope, owner },
) => {
  const profile = {
    companyId,
    scope,
    departmentId: owner.departmentId ?? null,
    positionId: owner.positionId ?? null,
    jobId: owner.jobId ?? null,
    employeeId: owner.employeeId ?? null,
    sections: [{ sectionType: "PERFORMANCE" }],
  };
  await assertGoalDefinitionActor(tx, {
    userId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });
};

export const assertTenantCompanyGate = async (tx, userId, companyId) => {
  const role = await tx.userCompanyRole.findFirst({
    where: {
      userId,
      companyId,
      company: { is: { isActive: true } },
    },
    select: { id: true },
  });

  const scope = await tx.userPositionScope.findFirst({
    where: {
      userId,
      companyId,
      company: { is: { isActive: true } },
    },
    select: { id: true },
  });

  if (!role && !scope) {
    throw createError("دسترسی به این شرکت مجاز نیست", 403, "FORBIDDEN");
  }
};