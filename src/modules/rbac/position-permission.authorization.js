import { isPositionInSubordinateSubtree } from "../positions/subordinates-scope.js";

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

export const getActorActivePositionIds = async (tx, userId, companyId) => {
  const employee = await getActorEmployee(tx, userId, companyId);
  if (!employee) {
    return [];
  }
  const rows = await tx.employeePositionAssignment.findMany({
    where: {
      employeeId: employee.id,
      companyId,
      status: "ACTIVE",
      deletedAt: null,
    },
    select: { positionId: true },
  });
  return [...new Set(rows.map((row) => row.positionId))];
};

export const positionPermissionGrantsForActor = async (
  tx,
  companyId,
  userId,
  permissionCode,
) => {
  const positionIds = await getActorActivePositionIds(tx, userId, companyId);
  if (positionIds.length === 0) {
    return [];
  }
  return tx.positionPermission.findMany({
    where: {
      companyId,
      positionId: { in: positionIds },
      permission: { code: permissionCode },
    },
    select: { positionId: true, scope: true },
  });
};

const sameDepartmentAsGrantPosition = async (
  tx,
  companyId,
  grantPositionId,
  targetPositionId,
) => {
  const [grantPos, targetPos] = await Promise.all([
    tx.position.findFirst({
      where: { id: grantPositionId, companyId },
      select: { departmentId: true },
    }),
    tx.position.findFirst({
      where: { id: targetPositionId, companyId },
      select: { departmentId: true },
    }),
  ]);
  if (!grantPos?.departmentId || !targetPos?.departmentId) {
    return false;
  }
  return grantPos.departmentId === targetPos.departmentId;
};

/**
 * PositionPermission (§15.3): grants bound to seats the actor currently holds.
 */
export const positionPermissionCoversPositionProfile = async (
  tx,
  companyId,
  userId,
  targetPositionId,
  permissionCode,
) => {
  if (!targetPositionId) {
    return false;
  }
  const grants = await positionPermissionGrantsForActor(
    tx,
    companyId,
    userId,
    permissionCode,
  );
  if (grants.length === 0) {
    return false;
  }

  for (const grant of grants) {
    if (targetPositionId === grant.positionId) {
      return true;
    }
    if (grant.scope === "OWN") {
      continue;
    }
    if (grant.scope === "DEPARTMENT") {
      if (
        await sameDepartmentAsGrantPosition(
          tx,
          companyId,
          grant.positionId,
          targetPositionId,
        )
      ) {
        return true;
      }
    }
    if (grant.scope === "COMPANY" || grant.scope === "GLOBAL") {
      if (
        await isPositionInSubordinateSubtree(
          tx,
          companyId,
          grant.positionId,
          targetPositionId,
        )
      ) {
        return true;
      }
    }
    if (
      await isPositionInSubordinateSubtree(
        tx,
        companyId,
        grant.positionId,
        targetPositionId,
      )
    ) {
      return true;
    }
  }

  return false;
};

export const positionPermissionCoversDepartmentProfile = async (
  tx,
  companyId,
  userId,
  departmentId,
  permissionCode,
) => {
  if (!departmentId) {
    return false;
  }
  const grants = await positionPermissionGrantsForActor(
    tx,
    companyId,
    userId,
    permissionCode,
  );
  for (const grant of grants) {
    const position = await tx.position.findFirst({
      where: { id: grant.positionId, companyId },
      select: { departmentId: true },
    });
    if (position?.departmentId === departmentId) {
      return true;
    }
    if (grant.scope === "COMPANY" || grant.scope === "GLOBAL") {
      const department = await tx.department.findFirst({
        where: { id: departmentId, companyId },
        select: { managerPositionId: true },
      });
      if (department?.managerPositionId === grant.positionId) {
        return true;
      }
    }
  }
  return false;
};