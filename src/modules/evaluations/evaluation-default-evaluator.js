import { buildEmployeeOrgContext } from "../org-structure/employee-org-context.service.js";
import { resolveDepartmentManager } from "../departments/department-manager.resolver.js";
import { getActiveDepartmentSubtreeIds } from "./evaluation-department-scope.util.js";

export const resolveDepartmentManagerProposal = async (
  prisma,
  { companyId, departmentId, asOfDate, excludeEmployeeId = null },
) => {
  const departments = await prisma.department.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { id: true, parentId: true, managerPositionId: true },
  });
  const departmentById = new Map(
    departments.map((department) => [department.id, department]),
  );
  const visited = new Set();
  let currentDepartmentId = departmentId;

  while (currentDepartmentId && !visited.has(currentDepartmentId)) {
    visited.add(currentDepartmentId);
    const department = departmentById.get(currentDepartmentId);
    if (!department) {
      break;
    }

    if (department.managerPositionId) {
      const position = await prisma.position.findFirst({
        where: {
          id: department.managerPositionId,
          companyId,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      const manager = position
        ? await resolveDepartmentManager(prisma, {
            companyId,
            departmentId: department.id,
            managerPositionId: department.managerPositionId,
            asOfDate,
          })
        : null;
      const managerEmployeeId = manager?.managerEmployee?.id;
      const activeManager = managerEmployeeId
        ? await prisma.employee.findFirst({
            where: {
              id: managerEmployeeId,
              companyId,
              employmentStatus: "ACTIVE",
            },
            select: { id: true },
          })
        : null;
      if (activeManager && managerEmployeeId !== excludeEmployeeId) {
        return {
          evaluatorEmployeeId: managerEmployeeId,
          sourceDepartmentId: department.id,
        };
      }
    }

    currentDepartmentId = department.parentId;
  }

  return null;
};

export const resolveDepartmentManagerEmployeeId = async (
  prisma,
  { companyId, departmentId, asOfDate, excludeEmployeeId = null },
) => {
  const proposal = await resolveDepartmentManagerProposal(prisma, {
    companyId,
    departmentId,
    asOfDate,
    excludeEmployeeId,
  });
  return proposal?.evaluatorEmployeeId ?? null;
};

const isActiveEmployee = async (prisma, companyId, employeeId) =>
  employeeId
    ? prisma.employee.findFirst({
        where: { id: employeeId, companyId, employmentStatus: "ACTIVE" },
        select: { id: true },
      })
    : null;

const isSameWorkDepartmentAs = async (
  prisma,
  companyId,
  employeeId,
  workDepartmentId,
  asOfDate,
) => {
  if (!employeeId || !workDepartmentId) {
    return false;
  }
  const other = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });
  const otherDeptId =
    other.position?.workDepartmentId ?? other.position?.departmentId ?? null;
  return otherDeptId === workDepartmentId;
};

export const resolveTopDownEvaluatorProposal = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    asOfDate,
    departmentManagerCache = null,
  },
) => {
  const context = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: evaluateeEmployeeId,
    asOfDate,
  });

  const workDepartmentId =
    context.position?.workDepartmentId ?? context.position?.departmentId ?? null;

  const directManagerId = context.directManager?.managerEmployee?.id;
  if (
    directManagerId &&
    directManagerId !== evaluateeEmployeeId &&
    (await isActiveEmployee(prisma, companyId, directManagerId))
  ) {
    return {
      evaluatorEmployeeId: directManagerId,
      source: "POSITION_MANAGER",
      sourceDepartmentId: workDepartmentId,
    };
  }

  for (const manager of context.reportingChain ?? []) {
    const employeeId = manager.occupantEmployeeId;
    if (
      !employeeId ||
      employeeId === evaluateeEmployeeId ||
      employeeId === directManagerId
    ) {
      continue;
    }
    if (
      (await isActiveEmployee(prisma, companyId, employeeId)) &&
      (await isSameWorkDepartmentAs(
        prisma,
        companyId,
        employeeId,
        workDepartmentId,
        asOfDate,
      ))
    ) {
      return {
        evaluatorEmployeeId: employeeId,
        source: "POSITION_HIERARCHY",
        sourceDepartmentId: workDepartmentId,
      };
    }
  }

  if (workDepartmentId) {
    let departmentProposal = null;
    if (departmentManagerCache) {
      if (!departmentManagerCache.has(workDepartmentId)) {
        departmentManagerCache.set(
          workDepartmentId,
          resolveDepartmentManagerProposal(prisma, {
            companyId,
            departmentId: workDepartmentId,
            asOfDate,
          }),
        );
      }
      departmentProposal = await departmentManagerCache.get(workDepartmentId);
      if (departmentProposal?.evaluatorEmployeeId === evaluateeEmployeeId) {
        departmentProposal = await resolveDepartmentManagerProposal(prisma, {
          companyId,
          departmentId: workDepartmentId,
          asOfDate,
          excludeEmployeeId: evaluateeEmployeeId,
        });
      }
    } else {
      departmentProposal = await resolveDepartmentManagerProposal(prisma, {
        companyId,
        departmentId: workDepartmentId,
        asOfDate,
        excludeEmployeeId: evaluateeEmployeeId,
      });
    }
    if (departmentProposal?.evaluatorEmployeeId) {
      return {
        ...departmentProposal,
        source: "DEPARTMENT_MANAGER",
      };
    }
  }

  return null;
};

export const resolveTopDownEvaluatorProposalForMode = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    asOfDate,
    topDownAllEvaluatedByUnitManager = false,
    departmentManagerCache = null,
  },
) => {
  const context = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: evaluateeEmployeeId,
    asOfDate,
  });
  const workDepartmentId =
    context.position?.workDepartmentId ?? context.position?.departmentId ?? null;

  if (topDownAllEvaluatedByUnitManager && workDepartmentId) {
    const managerEmployeeId = await resolveDepartmentManagerEmployeeId(prisma, {
      companyId,
      departmentId: workDepartmentId,
      asOfDate,
      excludeEmployeeId: evaluateeEmployeeId,
    });
    if (
      managerEmployeeId &&
      (await isActiveEmployee(prisma, companyId, managerEmployeeId))
    ) {
      return {
        evaluatorEmployeeId: managerEmployeeId,
        source: "DEPARTMENT_MANAGER",
        sourceDepartmentId: workDepartmentId,
      };
    }
  }

  return resolveTopDownEvaluatorProposal(prisma, {
    companyId,
    evaluateeEmployeeId,
    asOfDate,
    departmentManagerCache,
  });
};

export const resolveDefaultTopDownEvaluatorEmployeeId = async (
  prisma,
  { companyId, evaluateeEmployeeId, asOfDate },
) => {
  const proposal = await resolveTopDownEvaluatorProposal(prisma, {
    companyId,
    evaluateeEmployeeId,
    asOfDate,
  });
  return proposal?.evaluatorEmployeeId ?? null;
};

const resolveWorkDepartmentId = (context) =>
  context.position?.workDepartmentId ?? context.position?.departmentId ?? null;

/** ارزیابی توسط کارکنان: ارزیابی‌شونده = مافوق شغلی در همان واحد کاری */
export const resolveBottomUpEvaluateeProposal = async (
  prisma,
  { companyId, evaluatorEmployeeId, asOfDate, workDepartmentCache = null },
) => {
  const context = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: evaluatorEmployeeId,
    asOfDate,
  });
  const workDepartmentId = resolveWorkDepartmentId(context);
  if (!workDepartmentId) {
    return null;
  }

  const getWorkDepartmentIdForEmployee = async (employeeId) => {
    if (!employeeId) {
      return null;
    }
    if (workDepartmentCache?.has(employeeId)) {
      return workDepartmentCache.get(employeeId);
    }
    const employeeContext = await buildEmployeeOrgContext(prisma, {
      companyId,
      employeeId,
      asOfDate,
    });
    const departmentId = resolveWorkDepartmentId(employeeContext);
    workDepartmentCache?.set(employeeId, departmentId);
    return departmentId;
  };

  const isSameWorkUnit = async (employeeId) =>
    (await getWorkDepartmentIdForEmployee(employeeId)) === workDepartmentId;

  const directManagerId = context.directManager?.managerEmployee?.id;
  if (
    directManagerId &&
    directManagerId !== evaluatorEmployeeId &&
    (await isActiveEmployee(prisma, companyId, directManagerId)) &&
    (await isSameWorkUnit(directManagerId))
  ) {
    return {
      evaluateeEmployeeId: directManagerId,
      source: "POSITION_MANAGER",
    };
  }

  for (const manager of context.reportingChain ?? []) {
    const employeeId = manager.occupantEmployeeId;
    if (
      !employeeId ||
      employeeId === evaluatorEmployeeId ||
      employeeId === directManagerId
    ) {
      continue;
    }
    if (
      (await isActiveEmployee(prisma, companyId, employeeId)) &&
      (await isSameWorkUnit(employeeId))
    ) {
      return {
        evaluateeEmployeeId: employeeId,
        source: "POSITION_HIERARCHY",
      };
    }
  }

  const departmentProposal = await resolveDepartmentManagerProposal(prisma, {
    companyId,
    departmentId: workDepartmentId,
    asOfDate,
    excludeEmployeeId: evaluatorEmployeeId,
  });
  if (
    departmentProposal?.evaluatorEmployeeId &&
    (await isSameWorkUnit(departmentProposal.evaluatorEmployeeId))
  ) {
    return {
      evaluateeEmployeeId: departmentProposal.evaluatorEmployeeId,
      source: "DEPARTMENT_MANAGER",
    };
  }

  return null;
};

/** ارزیابی توسط کارکنان: ارزیاب پیش‌فرض برای ارزیابی‌شونده = زیردست مستقیم در همان واحد */
export const resolveBottomUpDefaultEvaluatorForEvaluatee = async (
  prisma,
  { companyId, evaluateeEmployeeId, asOfDate },
) => {
  const context = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: evaluateeEmployeeId,
    asOfDate,
  });
  const workDepartmentId = resolveWorkDepartmentId(context);
  const workDepartmentName = context.position?.workDepartmentName ?? null;

  const isSameWorkUnit = async (employeeId) => {
    if (!employeeId) {
      return false;
    }
    const employeeContext = await buildEmployeeOrgContext(prisma, {
      companyId,
      employeeId,
      asOfDate,
    });
    const otherName = employeeContext.position?.workDepartmentName ?? null;
    const otherId = resolveWorkDepartmentId(employeeContext);
    if (workDepartmentName && otherName) {
      return workDepartmentName === otherName;
    }
    return Boolean(workDepartmentId && otherId && workDepartmentId === otherId);
  };

  const candidates = [];
  for (const report of context.directReports ?? []) {
    const employeeId = report.occupantEmployeeId;
    if (
      !employeeId ||
      employeeId === evaluateeEmployeeId ||
      !(await isActiveEmployee(prisma, companyId, employeeId)) ||
      !(await isSameWorkUnit(employeeId))
    ) {
      continue;
    }
    candidates.push({ evaluatorEmployeeId: employeeId, source: "POSITION_MANAGER" });
  }

  candidates.sort((left, right) =>
    left.evaluatorEmployeeId.localeCompare(right.evaluatorEmployeeId),
  );
  if (candidates[0]) {
    return candidates[0];
  }

  if (workDepartmentId) {
    const subtree = await getActiveDepartmentSubtreeIds(prisma, companyId, [
      workDepartmentId,
    ]);
    const childDeptIds = subtree.filter((id) => id !== workDepartmentId);
    if (childDeptIds.length > 0) {
      const childEmployees = await prisma.employee.findMany({
        where: {
          companyId,
          employmentStatus: "ACTIVE",
          id: { not: evaluateeEmployeeId },
          positionAssignments: {
            some: {
              companyId,
              status: "ACTIVE",
              deletedAt: null,
              isPrimary: true,
              OR: [
                { workDepartmentId: { in: childDeptIds } },
                {
                  workDepartmentId: null,
                  position: { departmentId: { in: childDeptIds } },
                },
              ],
            },
          },
        },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      if (childEmployees[0]?.id) {
        return {
          evaluatorEmployeeId: childEmployees[0].id,
          source: "POSITION_HIERARCHY",
        };
      }
    }
  }

  return null;
};
