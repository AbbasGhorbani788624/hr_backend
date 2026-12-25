import {
  isAssignmentActiveOnDate,
  isJobAssignmentHistoricallyResolvable,
  isPositionAssignmentHistoricallyResolvable,
  resolvePrimaryJobAssignment,
  resolvePrimaryPositionAssignment,
  toDateOnly,
} from "../profile-resolution/assignment-resolution.js";
import { resolveWorkDepartmentId } from "../departments/work-department.js";
import { resolveDepartmentManager } from "../departments/department-manager.resolver.js";
import {
  isPositionRelationOperational,
  operationalPositionRelationWhereOnDate,
  pickPrimaryManagerialParentPositionId,
} from "../positions/position-relation-interval.js";

const personName = (person) =>
  [person?.firstName, person?.lastName].filter(Boolean).join(" ").trim() || null;

const assignmentTypesOrder = { PRIMARY: 0, TEMPORARY: 1, PROJECT: 2 };

export const resolveDirectReportsForPosition = async (
  prisma,
  { companyId, positionId, asOfDate },
) => {
  if (!positionId) {
    return [];
  }

  const relations = await prisma.positionRelation.findMany({
    where: {
      companyId,
      parentPositionId: positionId,
      relationType: "MANAGERIAL",
      ...operationalPositionRelationWhereOnDate(asOfDate),
    },
    select: {
      childPositionId: true,
      startDate: true,
      endDate: true,
      status: true,
      childPosition: { select: { id: true, title: true } },
    },
    orderBy: { childPositionId: "asc" },
  });

  const reports = [];
  for (const relation of relations) {
    if (!isPositionRelationOperational(relation, asOfDate)) {
      continue;
    }

    const assignments = await prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        positionId: relation.childPositionId,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: {
        id: true,
        assignmentType: true,
        startDate: true,
        endDate: true,
        status: true,
        deletedAt: true,
        employee: {
          select: {
            id: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    const { employee, ambiguous } = pickOccupantFromAssignments(
      assignments,
      asOfDate,
    );

    reports.push({
      positionId: relation.childPositionId,
      positionTitle: relation.childPosition?.title ?? null,
      occupantEmployeeId: employee?.id ?? null,
      occupantName: employee?.name ?? null,
      vacant: !employee && !ambiguous,
      ambiguousOccupant: ambiguous,
    });
  }

  return reports;
};

const comparePositionAssignments = (left, right) => {
  const typeDelta =
    (assignmentTypesOrder[left.assignmentType] ?? 99) -
    (assignmentTypesOrder[right.assignmentType] ?? 99);
  if (typeDelta !== 0) return typeDelta;
  const ls = toDateOnly(left.startDate);
  const rs = toDateOnly(right.startDate);
  if (ls !== rs) return ls < rs ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

export const findPrimaryManagerialParentPositionId = async (
  prisma,
  companyId,
  childPositionId,
  asOfDate = new Date(),
) => {
  const rows = await prisma.positionRelation.findMany({
    where: {
      companyId,
      childPositionId,
      relationType: "MANAGERIAL",
      isPrimary: true,
    },
    select: {
      id: true,
      parentPositionId: true,
      startDate: true,
      endDate: true,
      status: true,
    },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
  });
  return pickPrimaryManagerialParentPositionId(rows, asOfDate);
};

const pickOccupantFromAssignments = (rows, asOfDate) => {
  const active = rows.filter(
    (row) =>
      row.status === "ACTIVE" &&
      isPositionAssignmentHistoricallyResolvable(row) &&
      isAssignmentActiveOnDate(row, asOfDate),
  );
  if (active.length === 0) return { employee: null, ambiguous: false };
  active.sort(comparePositionAssignments);
  if (active.length > 1 && comparePositionAssignments(active[0], active[1]) === 0) {
    return { employee: null, ambiguous: true };
  }
  const winner = active[0];
  return {
    employee: winner.employee
      ? {
          id: winner.employee.id,
          name: personName(winner.employee.person),
        }
      : null,
    ambiguous: false,
  };
};

export const resolveDirectManagerForPosition = async (
  prisma,
  { companyId, positionId, asOfDate },
) => {
  const parentId = await findPrimaryManagerialParentPositionId(
    prisma,
    companyId,
    positionId,
    asOfDate,
  );
  if (!parentId) {
    return {
      parentPositionId: null,
      parentPositionTitle: null,
      managerEmployee: null,
      reason: "NO_PARENT_POSITION",
    };
  }

  const parentPosition = await prisma.position.findFirst({
    where: { id: parentId, companyId },
    select: { id: true, title: true },
  });

  const assignments = await prisma.employeePositionAssignment.findMany({
    where: {
      companyId,
      positionId: parentId,
      status: "ACTIVE",
      deletedAt: null,
    },
    select: {
      id: true,
      assignmentType: true,
      startDate: true,
      endDate: true,
      status: true,
      deletedAt: true,
      employee: {
        select: {
          id: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });

  const { employee, ambiguous } = pickOccupantFromAssignments(assignments, asOfDate);
  if (ambiguous) {
    return {
      parentPositionId: parentId,
      parentPositionTitle: parentPosition?.title ?? null,
      managerEmployee: null,
      reason: "AMBIGUOUS_PARENT_OCCUPANT",
    };
  }
  if (!employee) {
    return {
      parentPositionId: parentId,
      parentPositionTitle: parentPosition?.title ?? null,
      managerEmployee: null,
      reason: "PARENT_POSITION_VACANT",
    };
  }

  return {
    parentPositionId: parentId,
    parentPositionTitle: parentPosition?.title ?? null,
    managerEmployee: employee,
    reason: null,
  };
};

export const buildReportingChain = async (
  prisma,
  { companyId, positionId, asOfDate, maxHops = 12 },
) => {
  const chain = [];
  let currentId = positionId;
  const seen = new Set();

  for (let hop = 0; hop < maxHops && currentId; hop += 1) {
    if (seen.has(currentId)) break;
    seen.add(currentId);
    const parentId = await findPrimaryManagerialParentPositionId(
      prisma,
      companyId,
      currentId,
      asOfDate,
    );
    if (!parentId) break;
    const parent = await prisma.position.findFirst({
      where: { id: parentId, companyId },
      select: { id: true, title: true },
    });
    const assignments = await prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        positionId: parentId,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: {
        id: true,
        assignmentType: true,
        startDate: true,
        endDate: true,
        status: true,
        deletedAt: true,
        employee: {
          select: {
            id: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    const { employee } = pickOccupantFromAssignments(assignments, asOfDate);
    chain.push({
      positionId: parentId,
      positionTitle: parent?.title ?? null,
      occupantName: employee?.name ?? null,
      occupantEmployeeId: employee?.id ?? null,
    });
    currentId = parentId;
  }

  return chain;
};

const mapPositionAssignmentRow = async (prisma, companyId, row, asOfDate) => {
  const workDepartmentId = resolveWorkDepartmentId(row, row.position);
  let workDepartmentName = row.workDepartment?.name ?? null;
  if (!workDepartmentName && workDepartmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: workDepartmentId, companyId },
      select: { name: true },
    });
    workDepartmentName = dept?.name ?? null;
  }

  const asOf = toDateOnly(asOfDate);
  const start = toDateOnly(row.startDate);
  const end = row.endDate ? toDateOnly(row.endDate) : null;
  let assignmentTiming = "ACTIVE";
  if (start > asOf) assignmentTiming = "FUTURE";
  else if (end != null && end < asOf) assignmentTiming = "ENDED";
  else if (row.status !== "ACTIVE") assignmentTiming = "INACTIVE_STATUS";

  return {
    id: row.id,
    positionId: row.positionId,
    positionTitle: row.position?.title ?? null,
    workDepartmentId,
    workDepartmentName,
    structuralDepartmentName: row.position?.department?.name ?? null,
    startDate: start,
    endDate: end,
    status: row.status,
    assignmentTiming,
    isPrimary: row.isPrimary,
  };
};

export const buildEmployeeOrgContext = async (
  prisma,
  { companyId, employeeId, asOfDate = new Date() },
) => {
  const primaryPosition = await resolvePrimaryPositionAssignment(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });
  const primaryJob = await resolvePrimaryJobAssignment(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });

  let positionSummary = null;
  let directManager = null;
  let reportingChain = [];
  let directReports = [];

  if (primaryPosition) {
    const full = await prisma.employeePositionAssignment.findFirst({
      where: { id: primaryPosition.id, companyId },
      select: {
        id: true,
        positionId: true,
        workDepartmentId: true,
        startDate: true,
        endDate: true,
        status: true,
        isPrimary: true,
        assignmentType: true,
        workDepartment: { select: { id: true, name: true } },
        position: {
          select: {
            id: true,
            title: true,
            departmentId: true,
            department: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (full) {
      positionSummary = await mapPositionAssignmentRow(
        prisma,
        companyId,
        full,
        asOfDate,
      );
      directManager = await resolveDirectManagerForPosition(prisma, {
        companyId,
        positionId: full.positionId,
        asOfDate,
      });
      reportingChain = await buildReportingChain(prisma, {
        companyId,
        positionId: full.positionId,
        asOfDate,
      });
      directReports = await resolveDirectReportsForPosition(prisma, {
        companyId,
        positionId: full.positionId,
        asOfDate,
      });
    }
  }

  let jobSummary = null;
  if (primaryJob) {
    const asOf = toDateOnly(asOfDate);
    const start = toDateOnly(primaryJob.startDate);
    const end = primaryJob.endDate ? toDateOnly(primaryJob.endDate) : null;
    let assignmentTiming = "ACTIVE";
    if (start > asOf) assignmentTiming = "FUTURE";
    else if (end != null && end < asOf) assignmentTiming = "ENDED";
    else if (primaryJob.status !== "ACTIVE") assignmentTiming = "INACTIVE_STATUS";

    jobSummary = {
      id: primaryJob.id,
      jobId: primaryJob.jobId,
      jobTitle: primaryJob.job?.title ?? null,
      startDate: start,
      endDate: end,
      status: primaryJob.status,
      assignmentTiming,
      isPrimary: primaryJob.isPrimary,
    };
  }

  return {
    asOfDate: toDateOnly(asOfDate),
    position: positionSummary,
    job: jobSummary,
    directManager,
    reportingChain,
    directReports,
  };
};

const compareJobAssignments = (left, right) => {
  const ls = toDateOnly(left.startDate);
  const rs = toDateOnly(right.startDate);
  if (ls !== rs) return ls < rs ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

const pickPrimaryPositionRow = (rows, asOfDate) => {
  const active = rows.filter(
    (row) =>
      isPositionAssignmentHistoricallyResolvable(row) &&
      isAssignmentActiveOnDate(row, asOfDate),
  );
  if (active.length === 0) return null;
  active.sort(comparePositionAssignments);
  if (
    active.length > 1 &&
    comparePositionAssignments(active[0], active[1]) === 0
  ) {
    return null;
  }
  return active[0];
};

const pickPrimaryJobRow = (rows, asOfDate) => {
  const active = rows.filter(
    (row) =>
      isJobAssignmentHistoricallyResolvable(row) &&
      isAssignmentActiveOnDate(row, asOfDate),
  );
  if (active.length === 0) return null;
  active.sort(compareJobAssignments);
  if (active.length > 1 && compareJobAssignments(active[0], active[1]) === 0) {
    return null;
  }
  return active[0];
};

const positionTiming = (row, asOfDate) => {
  const asOf = toDateOnly(asOfDate);
  const start = toDateOnly(row.startDate);
  const end = row.endDate ? toDateOnly(row.endDate) : null;
  if (start > asOf) return "FUTURE";
  if (end != null && end < asOf) return "ENDED";
  if (row.status !== "ACTIVE") return "INACTIVE_STATUS";
  return "ACTIVE";
};

const jobTiming = (row, asOfDate) => {
  const asOf = toDateOnly(asOfDate);
  const start = toDateOnly(row.startDate);
  const end = row.endDate ? toDateOnly(row.endDate) : null;
  if (start > asOf) return "FUTURE";
  if (end != null && end < asOf) return "ENDED";
  if (row.status !== "ACTIVE") return "INACTIVE_STATUS";
  return "ACTIVE";
};

const resolveOccupantForPosition = (assignments, positionId, asOfDate) => {
  const rows = assignments.filter((row) => row.positionId === positionId);
  const { employee, ambiguous } = pickOccupantFromAssignments(rows, asOfDate);
  if (ambiguous) {
    return {
      employeeId: null,
      name: null,
      reason: "AMBIGUOUS_PARENT_OCCUPANT",
    };
  }
  if (!employee) {
    return { employeeId: null, name: null, reason: "PARENT_POSITION_VACANT" };
  }
  return { employeeId: employee.id, name: employee.name, reason: null };
};

export const buildOrgContextMapForEmployees = async (
  prisma,
  { companyId, employeeIds, asOfDate = new Date() },
) => {
  const uniqueIds = [...new Set(employeeIds.filter(Boolean))];
  const map = new Map();
  if (uniqueIds.length === 0) return map;

  const positionSelect = {
    id: true,
    employeeId: true,
    positionId: true,
    workDepartmentId: true,
    assignmentType: true,
    startDate: true,
    endDate: true,
    status: true,
    deletedAt: true,
    isPrimary: true,
    workDepartment: { select: { id: true, name: true } },
    position: {
      select: {
        id: true,
        title: true,
        departmentId: true,
        department: { select: { id: true, name: true } },
      },
    },
  };

  const [positionRows, jobRows, managerialRelations] = await Promise.all([
    prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        employeeId: { in: uniqueIds },
        isPrimary: true,
        status: { in: ["ACTIVE", "ENDED", "SUSPENDED"] },
        deletedAt: null,
      },
      select: positionSelect,
    }),
    prisma.employeeJobAssignment.findMany({
      where: {
        companyId,
        employeeId: { in: uniqueIds },
        isPrimary: true,
        status: { in: ["ACTIVE", "INACTIVE"] },
      },
      select: {
        id: true,
        employeeId: true,
        jobId: true,
        startDate: true,
        endDate: true,
        status: true,
        isPrimary: true,
        job: { select: { id: true, title: true } },
      },
    }),
    prisma.positionRelation.findMany({
      where: {
        companyId,
        relationType: "MANAGERIAL",
        isPrimary: true,
      },
      select: {
        id: true,
        childPositionId: true,
        parentPositionId: true,
        startDate: true,
        endDate: true,
        status: true,
      },
    }),
  ]);

  const parentByChild = new Map();
  const relationsByChild = new Map();
  for (const row of managerialRelations) {
    const bucket = relationsByChild.get(row.childPositionId) ?? [];
    bucket.push(row);
    relationsByChild.set(row.childPositionId, bucket);
  }
  for (const [childId, rows] of relationsByChild) {
    const parentId = pickPrimaryManagerialParentPositionId(rows, asOfDate);
    if (parentId) {
      parentByChild.set(childId, parentId);
    }
  }

  const positionsByEmployee = new Map();
  for (const row of positionRows) {
    const bucket = positionsByEmployee.get(row.employeeId) ?? [];
    bucket.push(row);
    positionsByEmployee.set(row.employeeId, bucket);
  }

  const jobsByEmployee = new Map();
  for (const row of jobRows) {
    const bucket = jobsByEmployee.get(row.employeeId) ?? [];
    bucket.push(row);
    jobsByEmployee.set(row.employeeId, bucket);
  }

  const primaryPositionByEmployee = new Map();
  const parentPositionIds = new Set();
  for (const employeeId of uniqueIds) {
    const primary = pickPrimaryPositionRow(
      positionsByEmployee.get(employeeId) ?? [],
      asOfDate,
    );
    if (primary) {
      primaryPositionByEmployee.set(employeeId, primary);
      const parentId = parentByChild.get(primary.positionId);
      if (parentId) parentPositionIds.add(parentId);
    }
  }

  const parentAssignments =
    parentPositionIds.size > 0
      ? await prisma.employeePositionAssignment.findMany({
          where: {
            companyId,
            positionId: { in: [...parentPositionIds] },
            status: "ACTIVE",
            deletedAt: null,
          },
          select: {
            id: true,
            positionId: true,
            assignmentType: true,
            startDate: true,
            endDate: true,
            status: true,
            deletedAt: true,
            employee: {
              select: {
                id: true,
                person: { select: { firstName: true, lastName: true } },
              },
            },
          },
        })
      : [];

  const deptIds = new Set();
  for (const row of primaryPositionByEmployee.values()) {
    const workId = resolveWorkDepartmentId(row, row.position);
    if (workId) deptIds.add(workId);
  }

  const departments =
    deptIds.size > 0
      ? await prisma.department.findMany({
          where: { companyId, id: { in: [...deptIds] } },
          select: { id: true, name: true },
        })
      : [];
  const deptNameById = new Map(departments.map((d) => [d.id, d.name]));

  for (const employeeId of uniqueIds) {
    const primary = primaryPositionByEmployee.get(employeeId);
    const primaryJob = pickPrimaryJobRow(
      jobsByEmployee.get(employeeId) ?? [],
      asOfDate,
    );

    let positionTitle = null;
    let workDepartmentName = null;
    let positionAssignmentTiming = "NONE";
    let directManagerName = null;
    let directManagerEmployeeId = null;
    let directManagerReason = null;

    if (primary) {
      positionTitle = primary.position?.title ?? null;
      positionAssignmentTiming = positionTiming(primary, asOfDate);
      const workId = resolveWorkDepartmentId(primary, primary.position);
      workDepartmentName =
        primary.workDepartment?.name ??
        (workId ? deptNameById.get(workId) : null) ??
        primary.position?.department?.name ??
        null;

      const parentId = parentByChild.get(primary.positionId);
      if (!parentId) {
        directManagerReason = "NO_PARENT_POSITION";
      } else {
        const occ = resolveOccupantForPosition(
          parentAssignments,
          parentId,
          asOfDate,
        );
        directManagerEmployeeId = occ.employeeId;
        directManagerName = occ.name;
        directManagerReason = occ.reason;
      }
    }

    map.set(employeeId, {
      workDepartmentName,
      positionTitle,
      jobTitle: primaryJob?.job?.title ?? null,
      directManagerEmployeeId,
      directManagerName,
      directManagerReason,
      positionAssignmentTiming,
      jobAssignmentTiming: primaryJob
        ? jobTiming(primaryJob, asOfDate)
        : "NONE",
    });
  }

  return map;
};

export const listActiveOccupantsForPositions = async (
  prisma,
  { companyId, positionIds, asOfDate = new Date() },
) => {
  const ids = [...new Set(positionIds.filter(Boolean))];
  const result = new Map(ids.map((id) => [id, []]));
  if (ids.length === 0) return result;

  const rows = await prisma.employeePositionAssignment.findMany({
    where: {
      companyId,
      positionId: { in: ids },
      status: { in: ["ACTIVE", "ENDED", "SUSPENDED"] },
      deletedAt: null,
    },
    select: {
      id: true,
      positionId: true,
      assignmentType: true,
      startDate: true,
      endDate: true,
      status: true,
      deletedAt: true,
      workDepartmentId: true,
      workDepartment: { select: { name: true } },
      employee: {
        select: {
          id: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });

  for (const row of rows) {
    if (!isPositionAssignmentHistoricallyResolvable(row)) continue;
    if (!isAssignmentActiveOnDate(row, asOfDate)) continue;
    const bucket = result.get(row.positionId) ?? [];
    bucket.push({
      assignmentId: row.id,
      employeeId: row.employee.id,
      name: personName(row.employee.person),
      workDepartmentName: row.workDepartment?.name ?? null,
      assignmentType: row.assignmentType,
    });
    result.set(row.positionId, bucket);
  }

  for (const [positionId, occupants] of result) {
    occupants.sort((a, b) => a.name.localeCompare(b.name, "fa"));
    result.set(positionId, occupants);
  }

  return result;
};

export { resolveDepartmentManager };