import { buildEmployeeOrgContext } from "../org-structure/employee-org-context.service.js";
import { resolveDepartmentManager } from "../departments/department-manager.resolver.js";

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
  const directManagerId = context.directManager?.managerEmployee?.id;
  const directManager = directManagerId
    ? await prisma.employee.findFirst({
        where: {
          id: directManagerId,
          companyId,
          employmentStatus: "ACTIVE",
        },
        select: { id: true },
      })
    : null;
  if (directManager && directManagerId !== evaluateeEmployeeId) {
    return {
      evaluatorEmployeeId: directManagerId,
      source: "POSITION_MANAGER",
      sourceDepartmentId: null,
    };
  }

  let chainManagerId = null;
  for (const manager of context.reportingChain ?? []) {
    const employeeId = manager.occupantEmployeeId;
    if (
      !employeeId ||
      employeeId === evaluateeEmployeeId ||
      employeeId === directManagerId
    ) {
      continue;
    }
    const activeManager = await prisma.employee.findFirst({
      where: {
        id: employeeId,
        companyId,
        employmentStatus: "ACTIVE",
      },
      select: { id: true },
    });
    if (activeManager) {
      chainManagerId = employeeId;
      break;
    }
  }
  if (chainManagerId) {
    return {
      evaluatorEmployeeId: chainManagerId,
      source: "POSITION_HIERARCHY",
      sourceDepartmentId: null,
    };
  }

  let departmentProposal = null;
  const departmentId = context.position?.workDepartmentId;
  if (departmentId) {
    if (departmentManagerCache) {
      if (!departmentManagerCache.has(departmentId)) {
        departmentManagerCache.set(
          departmentId,
          resolveDepartmentManagerProposal(prisma, {
            companyId,
            departmentId,
            asOfDate,
          }),
        );
      }
      departmentProposal = await departmentManagerCache.get(departmentId);
      if (departmentProposal?.evaluatorEmployeeId === evaluateeEmployeeId) {
        departmentProposal = await resolveDepartmentManagerProposal(prisma, {
          companyId,
          departmentId,
          asOfDate,
          excludeEmployeeId: evaluateeEmployeeId,
        });
      }
    } else {
      departmentProposal = await resolveDepartmentManagerProposal(prisma, {
        companyId,
        departmentId,
        asOfDate,
        excludeEmployeeId: evaluateeEmployeeId,
      });
    }
  }
  if (departmentProposal) {
    return {
      ...departmentProposal,
      source: "DEPARTMENT_MANAGER",
    };
  }

  return null;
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
