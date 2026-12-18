import { createError } from "../../errors/error.js";
import { buildEmployeeOrgContext } from "../org-structure/employee-org-context.service.js";
import {
  resolveDepartmentManagerEmployeeId,
  resolveDepartmentManagerProposal,
} from "./evaluation-default-evaluator.js";
import { listCompanyAdminEmployees } from "./evaluation-company-admins.service.js";
import { getActiveDepartmentSubtreeIds } from "./evaluation-department-scope.util.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

const resolveWorkDepartmentId = (context) =>
  context.position?.workDepartmentId ?? context.position?.departmentId ?? null;

const isActiveEmployee = (prisma, companyId, employeeId) =>
  employeeId
    ? prisma.employee.findFirst({
        where: { id: employeeId, companyId, employmentStatus: "ACTIVE" },
        select: { id: true },
      })
    : null;

const employeeListSelect = {
  id: true,
  employeeCode: true,
  employmentStatus: true,
  person: {
    select: {
      firstName: true,
      lastName: true,
    },
  },
};

const buildSearchWhere = (search) => {
  const normalizedSearch = typeof search === "string" ? search.trim() : "";
  if (!normalizedSearch) {
    return null;
  }
  return {
    OR: [
      { employeeCode: { contains: normalizedSearch, mode: "insensitive" } },
      {
        person: {
          is: {
            OR: [
              { firstName: { contains: normalizedSearch, mode: "insensitive" } },
              { lastName: { contains: normalizedSearch, mode: "insensitive" } },
            ],
          },
        },
      },
    ],
  };
};

const mapEmployeeRow = (employee, orgContext = null) => ({
  id: employee.id,
  employeeCode: employee.employeeCode,
  employmentStatus: employee.employmentStatus,
  person: {
    firstName: employee.person.firstName,
    lastName: employee.person.lastName,
  },
  orgContext,
});

const addUnitManagerEvaluateeTopDownEligible = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    asOfDate,
    workDepartmentId,
    context,
    eligible,
  },
) => {
  const directManagerId = context.directManager?.managerEmployee?.id;

  const departments = await prisma.department.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { id: true, parentId: true },
  });
  const byId = new Map(departments.map((item) => [item.id, item]));
  let parentId = byId.get(workDepartmentId)?.parentId ?? null;
  while (parentId) {
    const parentManagerId = await resolveDepartmentManagerEmployeeId(prisma, {
      companyId,
      departmentId: parentId,
      asOfDate,
      excludeEmployeeId: evaluateeEmployeeId,
    });
    if (parentManagerId) {
      eligible.add(parentManagerId);
    }
    parentId = byId.get(parentId)?.parentId ?? null;
  }

  for (const link of context.reportingChain ?? []) {
    const employeeId = link.occupantEmployeeId;
    if (employeeId && employeeId !== evaluateeEmployeeId) {
      eligible.add(employeeId);
    }
  }
  if (
    directManagerId &&
    directManagerId !== evaluateeEmployeeId &&
    (await isActiveEmployee(prisma, companyId, directManagerId))
  ) {
    eligible.add(directManagerId);
  }

  return eligible;
};

export const resolveTopDownEligibleEvaluatorIds = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    asOfDate,
    topDownAllEvaluatedByUnitManager = false,
  },
) => {
  const eligible = new Set();
  const evaluatee = await prisma.employee.findFirst({
    where: { id: evaluateeEmployeeId, companyId, employmentStatus: "ACTIVE" },
    select: { id: true },
  });
  if (!evaluatee) {
    return eligible;
  }

  const companyAdmins = await listCompanyAdminEmployees(prisma, companyId);
  for (const admin of companyAdmins) {
    if (admin.id !== evaluateeEmployeeId) {
      eligible.add(admin.id);
    }
  }

  const context = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: evaluateeEmployeeId,
    asOfDate,
  });
  const workDepartmentId = resolveWorkDepartmentId(context);
  const workDepartmentName = context.position?.workDepartmentName ?? null;

  if (workDepartmentId) {
    const workDeptManagerId = await resolveDepartmentManagerEmployeeId(prisma, {
      companyId,
      departmentId: workDepartmentId,
      asOfDate,
    });
    const evaluateeIsUnitManager = workDeptManagerId === evaluateeEmployeeId;

    if (topDownAllEvaluatedByUnitManager) {
      if (!evaluateeIsUnitManager) {
        const unitManagerId = await resolveDepartmentManagerEmployeeId(prisma, {
          companyId,
          departmentId: workDepartmentId,
          asOfDate,
          excludeEmployeeId: evaluateeEmployeeId,
        });
        if (unitManagerId) {
          eligible.add(unitManagerId);
        }
        return eligible;
      }
      return addUnitManagerEvaluateeTopDownEligible(prisma, {
        companyId,
        evaluateeEmployeeId,
        asOfDate,
        workDepartmentId,
        context,
        eligible,
      });
    }
  }

  const sameWorkUnit = async (employeeId) => {
    if (!employeeId) {
      return false;
    }
    const other = await buildEmployeeOrgContext(prisma, {
      companyId,
      employeeId,
      asOfDate,
    });
    const otherName = other.position?.workDepartmentName ?? null;
    const otherId = resolveWorkDepartmentId(other);
    if (workDepartmentName && otherName) {
      return workDepartmentName === otherName;
    }
    if (!workDepartmentId || !otherId) {
      return false;
    }
    return otherId === workDepartmentId;
  };

  const directManagerId = context.directManager?.managerEmployee?.id;
  if (
    directManagerId &&
    directManagerId !== evaluateeEmployeeId &&
    (await isActiveEmployee(prisma, companyId, directManagerId))
  ) {
    eligible.add(directManagerId);
  }

  if (!workDepartmentId) {
    return eligible;
  }

  const workDeptManagerId = await resolveDepartmentManagerEmployeeId(prisma, {
    companyId,
    departmentId: workDepartmentId,
    asOfDate,
  });
  const evaluateeIsUnitManager = workDeptManagerId === evaluateeEmployeeId;

  const visited = new Set();
  let currentManagerId = directManagerId;
  while (currentManagerId && !visited.has(currentManagerId)) {
    visited.add(currentManagerId);
    if (
      currentManagerId !== evaluateeEmployeeId &&
      (await sameWorkUnit(currentManagerId))
    ) {
      eligible.add(currentManagerId);
    }
    const managerContext = await buildEmployeeOrgContext(prisma, {
      companyId,
      employeeId: currentManagerId,
      asOfDate,
    });
    const managerDeptName = managerContext.position?.workDepartmentName ?? null;
    const managerDeptId = resolveWorkDepartmentId(managerContext);
    const stillSameUnit =
      workDepartmentName && managerDeptName
        ? workDepartmentName === managerDeptName
        : managerDeptId === workDepartmentId;
    if (!stillSameUnit) {
      break;
    }
    currentManagerId = managerContext.directManager?.managerEmployee?.id ?? null;
  }

  for (const link of context.reportingChain ?? []) {
    const employeeId = link.occupantEmployeeId;
    if (
      !employeeId ||
      employeeId === evaluateeEmployeeId ||
      employeeId === directManagerId
    ) {
      continue;
    }
    if (await sameWorkUnit(employeeId)) {
      eligible.add(employeeId);
    }
  }

  const unitManagerId = await resolveDepartmentManagerEmployeeId(prisma, {
    companyId,
    departmentId: workDepartmentId,
    asOfDate,
    excludeEmployeeId: evaluateeEmployeeId,
  });
  if (unitManagerId) {
    eligible.add(unitManagerId);
  }

  if (evaluateeIsUnitManager) {
    await addUnitManagerEvaluateeTopDownEligible(prisma, {
      companyId,
      evaluateeEmployeeId,
      asOfDate,
      workDepartmentId,
      context,
      eligible,
    });
  }

  return eligible;
};

const employeeReportsToManagerInSameUnit = (
  employeeOrg,
  managerId,
  orgByEmployeeId,
  workDepartmentName,
) => {
  if (!workDepartmentName || employeeOrg.employeeId === managerId) {
    return false;
  }
  let current = employeeOrg.directManagerEmployeeId ?? null;
  const visited = new Set();
  while (current && !visited.has(current)) {
    visited.add(current);
    if (current === managerId) {
      return true;
    }
    const manager = orgByEmployeeId.get(current);
    if (!manager || manager.workDepartmentName !== workDepartmentName) {
      return false;
    }
    current = manager.directManagerEmployeeId ?? null;
  }
  return false;
};

const isLowestInUnitHierarchy = (employeeOrg, orgByEmployeeId, scopeEmployeeIds) => {
  if (!employeeOrg.directManagerEmployeeId) {
    return true;
  }
  const manager = orgByEmployeeId.get(employeeOrg.directManagerEmployeeId);
  if (!manager) {
    return true;
  }
  if (manager.workDepartmentName !== employeeOrg.workDepartmentName) {
    return true;
  }
  return !scopeEmployeeIds.has(employeeOrg.directManagerEmployeeId);
};

export const resolveBottomUpEligibleEvaluatorIds = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    asOfDate,
    departmentIds = [],
    currentEvaluatorId = null,
  },
) => {
  const eligible = new Set();
  const evaluatee = await prisma.employee.findFirst({
    where: { id: evaluateeEmployeeId, companyId, employmentStatus: "ACTIVE" },
    select: { id: true },
  });
  if (!evaluatee) {
    return eligible;
  }

  const evaluateeContext = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: evaluateeEmployeeId,
    asOfDate,
  });
  const workDepartmentId = resolveWorkDepartmentId(evaluateeContext);
  const workDepartmentName = evaluateeContext.position?.workDepartmentName ?? null;

  const scopedDepartmentIds =
    departmentIds.length > 0
      ? await getActiveDepartmentSubtreeIds(prisma, companyId, departmentIds)
      : workDepartmentId
        ? [workDepartmentId]
        : [];

  const scopeMemberIds = [];
  if (scopedDepartmentIds.length > 0) {
    const rows = await prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: "ACTIVE",
        positionAssignments: {
          some: {
            companyId,
            status: "ACTIVE",
            deletedAt: null,
            isPrimary: true,
            OR: [
              { workDepartmentId: { in: scopedDepartmentIds } },
              {
                workDepartmentId: null,
                position: { departmentId: { in: scopedDepartmentIds } },
              },
            ],
          },
        },
      },
      select: { id: true },
    });
    scopeMemberIds.push(...rows.map((row) => row.id));
  }

  const scopeEmployeeIds = new Set(scopeMemberIds);
  const orgByEmployeeId = new Map();
  const evaluateeOrgRow = {
    employeeId: evaluateeEmployeeId,
    workDepartmentName,
    directManagerEmployeeId:
      evaluateeContext.directManager?.managerEmployee?.id ?? null,
  };
  orgByEmployeeId.set(evaluateeEmployeeId, evaluateeOrgRow);

  await Promise.all(
    scopeMemberIds.map(async (employeeId) => {
      if (employeeId === evaluateeEmployeeId) {
        return;
      }
      const context = await buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId,
        asOfDate,
      });
      orgByEmployeeId.set(employeeId, {
        employeeId,
        workDepartmentName: context.position?.workDepartmentName ?? null,
        directManagerEmployeeId:
          context.directManager?.managerEmployee?.id ?? null,
      });
    }),
  );

  const workDeptManagerId = workDepartmentId
    ? await resolveDepartmentManagerEmployeeId(prisma, {
        companyId,
        departmentId: workDepartmentId,
        asOfDate,
      })
    : null;
  const evaluateeIsUnitManager = workDeptManagerId === evaluateeEmployeeId;

  for (const report of evaluateeContext.directReports ?? []) {
    const reportEmployeeId = report.occupantEmployeeId;
    if (
      reportEmployeeId &&
      reportEmployeeId !== evaluateeEmployeeId &&
      (await isActiveEmployee(prisma, companyId, reportEmployeeId))
    ) {
      eligible.add(reportEmployeeId);
    }
  }

  let childDeptIds = [];
  let managedDeptIds = [];

  if (evaluateeIsUnitManager && departmentIds.length > 0) {
    const departments = await prisma.department.findMany({
      where: { companyId, status: "ACTIVE" },
      select: { id: true, parentId: true, managerPositionId: true },
    });
    for (const departmentId of departmentIds) {
      const proposal = await resolveDepartmentManagerProposal(prisma, {
        companyId,
        departmentId,
        asOfDate,
      });
      if (proposal?.evaluatorEmployeeId === evaluateeEmployeeId) {
        managedDeptIds.push(departmentId);
      }
    }
    const department = departments.find((item) => item.id === workDepartmentId);
    if (
      department &&
      (await resolveDepartmentManagerEmployeeId(prisma, {
        companyId,
        departmentId: workDepartmentId,
        asOfDate,
      })) === evaluateeEmployeeId
    ) {
      managedDeptIds.push(workDepartmentId);
    }
    managedDeptIds = [...new Set(managedDeptIds)];

    const companyAdmins = await listCompanyAdminEmployees(prisma, companyId);
    for (const admin of companyAdmins) {
      if (admin.id !== evaluateeEmployeeId) {
        eligible.add(admin.id);
      }
    }
  }

  const positionId = evaluateeContext.position?.positionId;
  if (positionId) {
    const positionManagedDepartments = await prisma.department.findMany({
      where: {
        companyId,
        status: "ACTIVE",
        managerPositionId: positionId,
      },
      select: { id: true },
    });
    for (const department of positionManagedDepartments) {
      managedDeptIds.push(department.id);
    }
    managedDeptIds = [...new Set(managedDeptIds)];
  }

  for (const rootId of managedDeptIds) {
    const subtree = await getActiveDepartmentSubtreeIds(prisma, companyId, [
      rootId,
    ]);
    for (const id of subtree) {
      if (id !== rootId) {
        childDeptIds.push(id);
      }
    }
  }
  childDeptIds = [...new Set(childDeptIds)];

  const childDeptNames = new Set();
  if (childDeptIds.length > 0) {
    const childDepartments = await prisma.department.findMany({
      where: { id: { in: childDeptIds }, companyId },
      select: { name: true },
    });
    for (const department of childDepartments) {
      if (department.name) {
        childDeptNames.add(department.name);
      }
    }
  }

  const managedDeptNames = new Set();
  if (managedDeptIds.length > 0) {
    const managed = await prisma.department.findMany({
      where: { id: { in: managedDeptIds }, companyId },
      select: { name: true },
    });
    for (const department of managed) {
      if (department.name) {
        managedDeptNames.add(department.name);
      }
    }
  }

  for (const employeeId of scopeMemberIds) {
    if (employeeId === evaluateeEmployeeId) {
      continue;
    }
    const employeeOrg = orgByEmployeeId.get(employeeId);
    if (!employeeOrg) {
      continue;
    }
    if (
      employeeReportsToManagerInSameUnit(
        employeeOrg,
        evaluateeEmployeeId,
        orgByEmployeeId,
        workDepartmentName,
      )
    ) {
      eligible.add(employeeId);
    }
  }

  let hasSubordinateInUnit = false;
  for (const employeeId of eligible) {
    if (employeeId === evaluateeEmployeeId) {
      continue;
    }
    const employeeOrg = orgByEmployeeId.get(employeeId);
    if (
      employeeOrg &&
      workDepartmentName &&
      employeeOrg.workDepartmentName === workDepartmentName
    ) {
      hasSubordinateInUnit = true;
      break;
    }
  }

  if (!hasSubordinateInUnit && workDepartmentId) {
    const evaluateeDeptSubtree = await getActiveDepartmentSubtreeIds(
      prisma,
      companyId,
      [workDepartmentId],
    );
    for (const departmentId of evaluateeDeptSubtree) {
      if (departmentId !== workDepartmentId) {
        childDeptIds.push(departmentId);
      }
    }
    childDeptIds = [...new Set(childDeptIds)];
    if (childDeptIds.length > 0) {
      const extraChildDepartments = await prisma.department.findMany({
        where: { id: { in: childDeptIds }, companyId },
        select: { name: true },
      });
      for (const department of extraChildDepartments) {
        if (department.name) {
          childDeptNames.add(department.name);
        }
      }
    }
  }

  if (evaluateeIsUnitManager) {
    for (const employeeId of scopeMemberIds) {
      if (employeeId === evaluateeEmployeeId) {
        continue;
      }
      const employeeOrg = orgByEmployeeId.get(employeeId);
      if (!employeeOrg) {
        continue;
      }
      if (
        workDepartmentName &&
        employeeOrg.workDepartmentName === workDepartmentName
      ) {
        eligible.add(employeeId);
        continue;
      }
      if (
        managedDeptNames.size > 0 &&
        employeeOrg.workDepartmentName &&
        managedDeptNames.has(employeeOrg.workDepartmentName)
      ) {
        eligible.add(employeeId);
      }
    }
  }

  const needsChildUnitPool =
    childDeptIds.length > 0 && (!hasSubordinateInUnit || evaluateeIsUnitManager);

  if (needsChildUnitPool) {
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
    });
    for (const row of childEmployees) {
      if (evaluateeIsUnitManager && currentEvaluatorId) {
        const currentEvaluatorOrg = orgByEmployeeId.get(currentEvaluatorId);
        if (
          currentEvaluatorOrg &&
          !isLowestInUnitHierarchy(
            currentEvaluatorOrg,
            orgByEmployeeId,
            scopeEmployeeIds,
          )
        ) {
          continue;
        }
      }
      eligible.add(row.id);
    }

    for (const employeeId of scopeMemberIds) {
      if (employeeId === evaluateeEmployeeId) {
        continue;
      }
      const employeeOrg = orgByEmployeeId.get(employeeId);
      if (
        employeeOrg?.workDepartmentName &&
        childDeptNames.has(employeeOrg.workDepartmentName)
      ) {
        eligible.add(employeeId);
      }
    }
  }

  eligible.delete(evaluateeEmployeeId);
  return eligible;
};

const primaryAssignmentActiveWhere = (companyId, asOfDate) => ({
  companyId,
  status: "ACTIVE",
  deletedAt: null,
  isPrimary: true,
  ...(asOfDate
    ? {
        AND: [
          { startDate: { lte: asOfDate } },
          {
            OR: [{ endDate: null }, { endDate: { gte: asOfDate } }],
          },
        ],
      }
    : {}),
});

const resolveSalesDepartmentId = async (prisma, companyId) => {
  const salesDepartment = await prisma.department.findFirst({
    where: { companyId, isSalesUnit: true, status: "ACTIVE" },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return salesDepartment?.id ?? null;
};

const listSalesUnitEligibleEvaluators = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    search = "",
    page = 1,
    limit = DEFAULT_LIMIT,
    asOfDate,
  },
) => {
  const normalizedPage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const normalizedLimit = Math.min(
    MAX_LIMIT,
    Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : DEFAULT_LIMIT),
  );
  const skip = (normalizedPage - 1) * normalizedLimit;

  const salesDepartmentId = await resolveSalesDepartmentId(prisma, companyId);
  if (!salesDepartmentId) {
    return {
      data: [],
      pagination: {
        page: normalizedPage,
        limit: normalizedLimit,
        total: 0,
        totalPages: 0,
      },
    };
  }

  const salesDepartmentIds = await getActiveDepartmentSubtreeIds(
    prisma,
    companyId,
    [salesDepartmentId],
  );
  const assignmentBase = primaryAssignmentActiveWhere(companyId, asOfDate);
  const assignmentExtra = {
    OR: [
      { workDepartmentId: { in: salesDepartmentIds } },
      {
        workDepartmentId: null,
        position: { departmentId: { in: salesDepartmentIds } },
      },
    ],
  };

  const searchWhere = buildSearchWhere(search);
  const where = {
    companyId,
    employmentStatus: "ACTIVE",
    id: { not: evaluateeEmployeeId },
    positionAssignments: {
      some: {
        ...assignmentBase,
        ...assignmentExtra,
      },
    },
    ...(searchWhere ? searchWhere : {}),
  };

  const [employees, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: [
        { person: { lastName: "asc" } },
        { person: { firstName: "asc" } },
        { id: "asc" },
      ],
      skip,
      take: normalizedLimit,
      select: employeeListSelect,
    }),
    prisma.employee.count({ where }),
  ]);

  const orgContexts = await Promise.all(
    employees.map((employee) =>
      buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId: employee.id,
        asOfDate,
      }).then((context) => ({
        workDepartmentName: context.position?.workDepartmentName ?? null,
        positionTitle: context.position?.title ?? null,
        directManagerEmployeeId:
          context.directManager?.managerEmployee?.id ?? null,
        directManagerName: context.directManager?.managerEmployee?.name ?? null,
        directManagerReason: context.directManager?.reason ?? null,
      })),
    ),
  );

  return {
    data: employees.map((employee, index) =>
      mapEmployeeRow(employee, orgContexts[index]),
    ),
    pagination: {
      page: normalizedPage,
      limit: normalizedLimit,
      total,
      totalPages: Math.ceil(total / normalizedLimit),
    },
  };
};

const listPeerOrInternalEligibleEvaluators = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    relationship,
    search = "",
    page = 1,
    limit = DEFAULT_LIMIT,
    asOfDate,
  },
) => {
  const normalizedPage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const normalizedLimit = Math.min(
    MAX_LIMIT,
    Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : DEFAULT_LIMIT),
  );
  const skip = (normalizedPage - 1) * normalizedLimit;

  const evaluateeContext = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: evaluateeEmployeeId,
    asOfDate,
  });
  const evaluateeDepartmentId = resolveWorkDepartmentId(evaluateeContext);

  const assignmentBase = primaryAssignmentActiveWhere(companyId, asOfDate);
  let assignmentExtra = {};
  if (relationship === "INTERNAL_CUSTOMER" && evaluateeDepartmentId) {
    assignmentExtra = {
      OR: [
        { workDepartmentId: { not: evaluateeDepartmentId } },
        {
          workDepartmentId: null,
          position: { departmentId: { not: evaluateeDepartmentId } },
        },
      ],
    };
  }

  const searchWhere = buildSearchWhere(search);
  const where = {
    companyId,
    employmentStatus: "ACTIVE",
    id: { not: evaluateeEmployeeId },
    positionAssignments: {
      some: {
        ...assignmentBase,
        ...assignmentExtra,
      },
    },
    ...(searchWhere ? searchWhere : {}),
  };

  const [employees, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: [
        { person: { lastName: "asc" } },
        { person: { firstName: "asc" } },
        { id: "asc" },
      ],
      skip,
      take: normalizedLimit,
      select: employeeListSelect,
    }),
    prisma.employee.count({ where }),
  ]);

  const orgContexts = await Promise.all(
    employees.map((employee) =>
      buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId: employee.id,
        asOfDate,
      }).then((context) => ({
        workDepartmentName: context.position?.workDepartmentName ?? null,
        positionTitle: context.position?.title ?? null,
        directManagerEmployeeId:
          context.directManager?.managerEmployee?.id ?? null,
        directManagerName: context.directManager?.managerEmployee?.name ?? null,
        directManagerReason: context.directManager?.reason ?? null,
      })),
    ),
  );

  return {
    data: employees.map((employee, index) =>
      mapEmployeeRow(employee, orgContexts[index]),
    ),
    pagination: {
      page: normalizedPage,
      limit: normalizedLimit,
      total,
      totalPages: Math.ceil(total / normalizedLimit),
    },
  };
};

export const listEligibleEvaluators = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    relationship,
    search = "",
    page = 1,
    limit = DEFAULT_LIMIT,
    asOfDate,
    departmentIds = [],
    currentEvaluatorId = null,
    topDownAllEvaluatedByUnitManager = false,
  },
) => {
  const normalizedPage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const normalizedLimit = Math.min(
    MAX_LIMIT,
    Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : DEFAULT_LIMIT),
  );
  const skip = (normalizedPage - 1) * normalizedLimit;

  let eligibleIds;
  if (relationship === "TOP_DOWN") {
    eligibleIds = await resolveTopDownEligibleEvaluatorIds(prisma, {
      companyId,
      evaluateeEmployeeId,
      asOfDate,
      topDownAllEvaluatedByUnitManager: topDownAllEvaluatedByUnitManager === true,
    });
  } else if (relationship === "BOTTOM_UP") {
    eligibleIds = await resolveBottomUpEligibleEvaluatorIds(prisma, {
      companyId,
      evaluateeEmployeeId,
      asOfDate,
      departmentIds,
      currentEvaluatorId,
    });
  } else if (relationship === "PEER" || relationship === "INTERNAL_CUSTOMER") {
    return listPeerOrInternalEligibleEvaluators(prisma, {
      companyId,
      evaluateeEmployeeId,
      relationship,
      search,
      page: normalizedPage,
      limit: normalizedLimit,
      asOfDate,
    });
  } else if (relationship === "EXTERNAL_CUSTOMER") {
    return listSalesUnitEligibleEvaluators(prisma, {
      companyId,
      evaluateeEmployeeId,
      search,
      page: normalizedPage,
      limit: normalizedLimit,
      asOfDate,
    });
  } else {
    throw createError("روش ارزیابی برای جست‌وجوی ارزیاب پشتیبانی نمی‌شود", 422, "INVALID_RELATIONSHIP");
  }

  eligibleIds.delete(evaluateeEmployeeId);
  const idList = [...eligibleIds];
  if (idList.length === 0) {
    return {
      data: [],
      pagination: {
        page: normalizedPage,
        limit: normalizedLimit,
        total: 0,
        totalPages: 0,
      },
    };
  }

  const searchWhere = buildSearchWhere(search);
  const where = {
    companyId,
    employmentStatus: "ACTIVE",
    id: { in: idList },
    ...(searchWhere ? searchWhere : {}),
  };

  const [employees, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: [
        { person: { lastName: "asc" } },
        { person: { firstName: "asc" } },
        { id: "asc" },
      ],
      skip,
      take: normalizedLimit,
      select: employeeListSelect,
    }),
    prisma.employee.count({ where }),
  ]);

  const orgContexts = await Promise.all(
    employees.map((employee) =>
      buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId: employee.id,
        asOfDate,
      }).then((context) => ({
        workDepartmentName: context.position?.workDepartmentName ?? null,
        positionTitle: context.position?.title ?? null,
        directManagerEmployeeId:
          context.directManager?.managerEmployee?.id ?? null,
        directManagerName: context.directManager?.managerEmployee?.name ?? null,
        directManagerReason: context.directManager?.reason ?? null,
      })),
    ),
  );

  return {
    data: employees.map((employee, index) =>
      mapEmployeeRow(employee, orgContexts[index]),
    ),
    pagination: {
      page: normalizedPage,
      limit: normalizedLimit,
      total,
      totalPages: Math.ceil(total / normalizedLimit),
    },
  };
};

export const assertEvaluatorEligibleForAssignment = async (
  prisma,
  {
    companyId,
    evaluateeEmployeeId,
    evaluatorEmployeeId,
    relationship,
    asOfDate,
    departmentIds = [],
    currentEvaluatorId = null,
    topDownAllEvaluatedByUnitManager = false,
  },
) => {
  if (!evaluatorEmployeeId || evaluatorEmployeeId === evaluateeEmployeeId) {
    throw createError(
      "ارزیاب نمی‌تواند خودِ ارزیابی‌شونده باشد",
      422,
      "SELF_EVALUATION",
    );
  }

  let eligibleIds;
  if (relationship === "TOP_DOWN") {
    eligibleIds = await resolveTopDownEligibleEvaluatorIds(prisma, {
      companyId,
      evaluateeEmployeeId,
      asOfDate,
      topDownAllEvaluatedByUnitManager: topDownAllEvaluatedByUnitManager === true,
    });
  } else if (relationship === "BOTTOM_UP") {
    eligibleIds = await resolveBottomUpEligibleEvaluatorIds(prisma, {
      companyId,
      evaluateeEmployeeId,
      asOfDate,
      departmentIds,
      currentEvaluatorId,
    });
  } else if (relationship === "PEER") {
    if (!(await isActiveEmployee(prisma, companyId, evaluatorEmployeeId))) {
      throw createError(
        "ارزیاب انتخاب‌شده فعال نیست",
        422,
        "INVALID_STRUCTURAL_EVALUATOR",
      );
    }
    return;
  } else if (relationship === "EXTERNAL_CUSTOMER") {
    const salesDepartmentId = await resolveSalesDepartmentId(prisma, companyId);
    if (!salesDepartmentId) {
      throw createError(
        "برای ارزیابی مشتری خارجی، ابتدا واحد فروش را تعریف کنید",
        422,
        "NO_SALES_DEPARTMENT",
      );
    }
    const salesDepartmentIds = await getActiveDepartmentSubtreeIds(
      prisma,
      companyId,
      [salesDepartmentId],
    );
    const evaluatorContext = await buildEmployeeOrgContext(prisma, {
      companyId,
      employeeId: evaluatorEmployeeId,
      asOfDate,
    });
    const evaluatorDepartmentId = resolveWorkDepartmentId(evaluatorContext);
    if (
      !evaluatorDepartmentId ||
      !salesDepartmentIds.includes(evaluatorDepartmentId)
    ) {
      throw createError(
        "ارزیاب مشتری خارجی باید از واحد فروش باشد",
        422,
        "INVALID_SALES_EVALUATOR",
      );
    }
    if (!(await isActiveEmployee(prisma, companyId, evaluatorEmployeeId))) {
      throw createError(
        "ارزیاب انتخاب‌شده فعال نیست",
        422,
        "INVALID_STRUCTURAL_EVALUATOR",
      );
    }
    return;
  } else if (relationship === "INTERNAL_CUSTOMER") {
    const [evaluateeContext, evaluatorContext] = await Promise.all([
      buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId: evaluateeEmployeeId,
        asOfDate,
      }),
      buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId: evaluatorEmployeeId,
        asOfDate,
      }),
    ]);
    const evaluateeDepartmentId = resolveWorkDepartmentId(evaluateeContext);
    const evaluatorDepartmentId = resolveWorkDepartmentId(evaluatorContext);
    if (
      !evaluateeDepartmentId ||
      !evaluatorDepartmentId ||
      evaluateeDepartmentId === evaluatorDepartmentId
    ) {
      throw createError(
        "ارزیاب مشتری داخلی باید از واحد سازمانی دیگری باشد",
        422,
        "INVALID_INTERNAL_CUSTOMER",
      );
    }
    return;
  } else {
    return;
  }

  if (!eligibleIds.has(evaluatorEmployeeId)) {
    throw createError(
      "ارزیاب انتخاب‌شده در محدودهٔ ساختاری مجاز نیست",
      422,
      "INVALID_STRUCTURAL_EVALUATOR",
    );
  }
};