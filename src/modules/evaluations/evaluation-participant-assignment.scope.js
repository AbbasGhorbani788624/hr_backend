import { createError } from "../../errors/error.js";

export const assertAssignmentBelongsToCycleParticipant = async (
  prisma,
  { companyId, participantId, assignmentId },
) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: {
      id: assignmentId,
      companyId,
      cycleParticipantId: participantId,
    },
  });
  if (!assignment) {
    throw createError(
      "تخصیص به این شرکت‌کننده دوره تعلق ندارد",
      404,
      "EVALUATION_ASSIGNMENT_NOT_IN_PARTICIPANT",
    );
  }
  return assignment;
};