/**
 * Shared primary-assignment demotion for position and job stints.
 */

export const demoteOverlappingPrimaryPositionAssignments = async (
  tx,
  { companyId, employeeId },
  assignmentRange,
  excludedAssignmentId = null,
) => {
  await tx.employeePositionAssignment.updateMany({
    where: {
      companyId,
      employeeId,
      isPrimary: true,
      status: { in: ["ACTIVE", "ENDED"] },
      deletedAt: null,
      ...(excludedAssignmentId ? { id: { not: excludedAssignmentId } } : {}),
      ...(assignmentRange.endDate
        ? { startDate: { lte: assignmentRange.endDate } }
        : {}),
      OR: [{ endDate: null }, { endDate: { gte: assignmentRange.startDate } }],
    },
    data: { isPrimary: false },
  });
};

export const demoteOverlappingPrimaryJobAssignments = async (
  tx,
  { companyId, employeeId },
  assignmentRange,
  excludedAssignmentId = null,
) => {
  await tx.employeeJobAssignment.updateMany({
    where: {
      companyId,
      employeeId,
      isPrimary: true,
      status: "ACTIVE",
      ...(excludedAssignmentId ? { id: { not: excludedAssignmentId } } : {}),
      ...(assignmentRange.endDate
        ? { startDate: { lte: assignmentRange.endDate } }
        : {}),
      OR: [{ endDate: null }, { endDate: { gte: assignmentRange.startDate } }],
    },
    data: { isPrimary: false },
  });
};