const assignmentTypesOrder = { PRIMARY: 0, TEMPORARY: 1, PROJECT: 2 };

const toDateOnly = (value) => {
  if (value == null) {
    return new Date().toISOString().slice(0, 10);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
};

const isActiveOnDate = (assignment, asOfDate) => {
  const start = toDateOnly(assignment.startDate);
  const end = assignment.endDate ? toDateOnly(assignment.endDate) : null;
  if (start > asOfDate) {
    return false;
  }
  if (end != null && end < asOfDate) {
    return false;
  }
  return true;
};

const compareAssignments = (left, right) => {
  const typeDelta =
    (assignmentTypesOrder[left.assignmentType] ?? 99) -
    (assignmentTypesOrder[right.assignmentType] ?? 99);
  if (typeDelta !== 0) {
    return typeDelta;
  }

  const leftStart = toDateOnly(left.startDate);
  const rightStart = toDateOnly(right.startDate);
  if (leftStart !== rightStart) {
    return leftStart < rightStart ? -1 : 1;
  }

  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

export const resolveDepartmentManager = async (
  prisma,
  { companyId, departmentId, managerPositionId, asOfDate = new Date() },
) => {
  const asOf = toDateOnly(asOfDate);

  if (!managerPositionId) {
    return {
      managerPositionId: null,
      managerEmployee: null,
      assignment: null,
      asOfDate: asOf,
    };
  }

  const candidates = await prisma.employeePositionAssignment.findMany({
    where: {
      companyId,
      positionId: managerPositionId,
      status: "ACTIVE",
      deletedAt: null,
    },
    orderBy: [{ startDate: "asc" }, { id: "asc" }],
    select: {
      id: true,
      employeeId: true,
      positionId: true,
      assignmentType: true,
      startDate: true,
      endDate: true,
      employee: {
        select: {
          id: true,
          companyId: true,
          person: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
      },
    },
  });

  const active = candidates.filter((row) => isActiveOnDate(row, asOf));
  if (active.length === 0) {
    return {
      managerPositionId,
      managerEmployee: null,
      assignment: null,
      asOfDate: asOf,
    };
  }

  active.sort(compareAssignments);
  const winner = active[0];
  if (active.length > 1 && compareAssignments(active[0], active[1]) === 0) {
    return {
      managerPositionId,
      managerEmployee: null,
      assignment: null,
      asOfDate: asOf,
      ambiguous: true,
    };
  }

  return {
    managerPositionId,
    managerEmployee: {
      id: winner.employee.id,
      firstName: winner.employee.person?.firstName ?? null,
      lastName: winner.employee.person?.lastName ?? null,
    },
    assignment: {
      id: winner.id,
      employeeId: winner.employeeId,
      positionId: winner.positionId,
      startDate: toDateOnly(winner.startDate),
      endDate: winner.endDate ? toDateOnly(winner.endDate) : null,
    },
    asOfDate: asOf,
  };
};