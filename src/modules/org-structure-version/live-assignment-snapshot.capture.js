import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

const personDisplayName = (person) => {
  if (!person) {
    return "کارمند";
  }
  const name = [person.firstName, person.lastName].filter(Boolean).join(" ").trim();
  return name || "کارمند";
};

const mapDate = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

/**
 * Capture all non-deleted Live position/job assignment rows into snapshot payload shape.
 * Independent of Live after persist (new UUID rows in org_structure_version_* tables).
 */
export const captureLiveEmployeeAssignmentsSnapshot = async (prisma, { companyId }) => {
  const [positionRows, jobRows] = await Promise.all([
    prisma.employeePositionAssignment.findMany({
      where: { companyId, deletedAt: null },
      orderBy: [{ employeeId: "asc" }, { startDate: "asc" }, { id: "asc" }],
      select: {
        id: true,
        employeeId: true,
        positionId: true,
        workDepartmentId: true,
        assignmentType: true,
        isPrimary: true,
        startDate: true,
        endDate: true,
        status: true,
        employee: {
          select: {
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
      },
    }),
    prisma.employeeJobAssignment.findMany({
      where: { companyId },
      orderBy: [{ employeeId: "asc" }, { startDate: "asc" }, { id: "asc" }],
      select: {
        id: true,
        employeeId: true,
        jobId: true,
        isPrimary: true,
        startDate: true,
        endDate: true,
        status: true,
        employee: {
          select: {
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
      },
    }),
  ]);

  return {
    employeePositionAssignments: positionRows.map((row) => ({
      employeeId: row.employeeId,
      employeeDisplayName: personDisplayName(row.employee.person),
      employeeCode: row.employee.employeeCode ?? null,
      positionEntityId: row.positionId,
      workDepartmentEntityId: row.workDepartmentId ?? null,
      assignmentType: row.assignmentType,
      isPrimary: row.isPrimary,
      startDate: mapDate(row.startDate),
      endDate: row.endDate ? mapDate(row.endDate) : null,
      status: row.status,
      sourceLiveAssignmentId: row.id,
      provenance: "LIVE_CAPTURE",
    })),
    employeeJobAssignments: jobRows.map((row) => ({
      employeeId: row.employeeId,
      employeeDisplayName: personDisplayName(row.employee.person),
      employeeCode: row.employee.employeeCode ?? null,
      jobEntityId: row.jobId,
      isPrimary: row.isPrimary,
      startDate: mapDate(row.startDate),
      endDate: row.endDate ? mapDate(row.endDate) : null,
      status: row.status,
      sourceLiveAssignmentId: row.id,
      provenance: "LIVE_CAPTURE",
    })),
  };
};

export const assignmentPayloadDatesForPersist = (row) => ({
  startDate: row.startDate,
  endDate: row.endDate ?? null,
});

export const toDateOnlyFromPayload = toDateOnly;