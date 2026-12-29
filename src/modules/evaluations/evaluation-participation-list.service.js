import { createError } from "../../errors/error.js";
import { mapAssignment } from "./evaluation.serialization.js";
import { resolveSelfAssessmentDisplayStatus } from "./evaluation-self-assessment-display.js";
import {
  buildAssignmentPhaseTimeline,
  isPhasePastDeadlineButOpen,
  resolveAssignmentFailedPhase,
  resolveCurrentPhaseRemainingMs,
} from "./evaluation-participation-phase-display.js";
import { sortParticipationAssignmentsNewestFirst } from "./evaluation-participation-cartable-sort.js";
const getActorEmployeeId = async (prisma, userId, companyId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: {
          employee: { select: { id: true, companyId: true } },
        },
      },
    },
  });
  const employee = user?.person?.employee ?? null;
  if (!employee || employee.companyId !== companyId) {
    return null;
  }
  return employee.id;
};

export const listParticipationAssignments = async (
  prisma,
  { companyId, userId, now = new Date() },
) => {
  const employeeId = await getActorEmployeeId(prisma, userId, companyId);
  if (!employeeId) {
    throw createError("کارمند این شرکت یافت نشد", 403, "FORBIDDEN");
  }

  const rows = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: { not: "CANCELLED" },
      OR: [
        { evaluateeEmployeeId: employeeId },
        { evaluatorEmployeeId: employeeId },
      ],
    },
    include: {
      evaluatee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      evaluatorEmployee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      phases: { orderBy: { phase: "asc" } },
      cycle: true,
    },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });

  const selfAssessmentRows = await prisma.evaluationSelfAssessment.findMany({
    where: {
      companyId,
      assignmentId: { in: rows.map((item) => item.id) },
    },
    select: {
      assignmentId: true,
      status: true,
      analysisOutput: true,
      analysisError: true,
    },
  });
  const selfAssessmentByAssignment = new Map(
    selfAssessmentRows.map((item) => [item.assignmentId, item]),
  );

  const items = rows.map((row) => {
    const mapped = mapAssignment(row);
    const role =
      row.evaluateeEmployeeId === employeeId
        ? "EVALUATEE"
        : row.evaluatorEmployeeId === employeeId
          ? "EVALUATOR"
          : null;
    const selfAssessmentRow = selfAssessmentByAssignment.get(row.id) ?? null;
    return {
      ...mapped,
      participationRole: role,
      phaseOverdue: isPhasePastDeadlineButOpen(row, now),
      currentPhaseRemainingMs: resolveCurrentPhaseRemainingMs(row, now),
      phaseTimeline: buildAssignmentPhaseTimeline(row, now),
      failedPhase: resolveAssignmentFailedPhase(row),
      selfAssessmentDisplayStatus: resolveSelfAssessmentDisplayStatus(
        selfAssessmentRow,
      ),
    };
  });
  return sortParticipationAssignmentsNewestFirst(items);
};