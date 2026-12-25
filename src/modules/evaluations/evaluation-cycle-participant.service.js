import { createError } from "../../errors/error.js";
import {
  pickPrimaryGoalAssignmentId,
  UNIT_DELEGATED_ASSIGNMENT_SOURCE,
} from "./evaluation-cycle-participant-primary.js";

const participantInclude = {
  evaluatee: {
    select: {
      id: true,
      employeeCode: true,
      person: { select: { firstName: true, lastName: true } },
    },
  },
  primaryGoalAssignment: {
    select: {
      id: true,
      relationship: true,
      evaluatorEmployeeId: true,
      orgSnapshot: true,
    },
  },
  _count: { select: { assignments: true } },
};

export const mapCycleParticipant = (row) => {
  if (!row) {
    return null;
  }
  const person = row.evaluatee?.person;
  return {
    id: row.id,
    companyId: row.companyId,
    cycleId: row.cycleId,
    evaluateeEmployeeId: row.evaluateeEmployeeId,
    primaryGoalAssignmentId: row.primaryGoalAssignmentId,
    assignmentCount: row._count?.assignments,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    evaluatee: row.evaluatee
      ? {
          id: row.evaluatee.id,
          employeeCode: row.evaluatee.employeeCode,
          name: person
            ? `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim()
            : null,
        }
      : undefined,
    primaryGoalAssignment: row.primaryGoalAssignment ?? undefined,
  };
};

export const getCycleParticipantById = async (prisma, { companyId, participantId }) => {
  const row = await prisma.evaluationCycleParticipant.findFirst({
    where: { id: participantId, companyId },
    include: participantInclude,
  });
  if (!row) {
    throw createError("شرکت‌کننده دوره یافت نشد", 404, "EVALUATION_CYCLE_PARTICIPANT_NOT_FOUND");
  }
  return mapCycleParticipant(row);
};

export const getCycleParticipantForEvaluatee = async (
  prisma,
  { companyId, cycleId, evaluateeEmployeeId },
) => {
  const row = await prisma.evaluationCycleParticipant.findFirst({
    where: { companyId, cycleId, evaluateeEmployeeId },
    include: participantInclude,
  });
  if (!row) {
    throw createError("شرکت‌کننده دوره یافت نشد", 404, "EVALUATION_CYCLE_PARTICIPANT_NOT_FOUND");
  }
  return mapCycleParticipant(row);
};

export const listCycleParticipants = async (prisma, { companyId, cycleId }) => {
  const rows = await prisma.evaluationCycleParticipant.findMany({
    where: { companyId, cycleId },
    include: participantInclude,
    orderBy: [{ evaluateeEmployeeId: "asc" }],
  });
  return rows.map(mapCycleParticipant);
};

const recomputePrimaryGoalAssignment = async (tx, { companyId, participantId }) => {
  const assignments = await tx.evaluationAssignment.findMany({
    where: { companyId, cycleParticipantId: participantId },
    select: {
      id: true,
      relationship: true,
      orgSnapshot: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const primaryGoalAssignmentId = pickPrimaryGoalAssignmentId(assignments);

  await tx.evaluationCycleParticipant.update({
    where: { id: participantId },
    data: { primaryGoalAssignmentId },
  });

  return primaryGoalAssignmentId;
};

/**
 * Ensures a cycle participant row exists for the evaluatee and links assignments.
 * @returns {Promise<{ id: string, primaryGoalAssignmentId: string | null }>}
 */
export const ensureCycleParticipantForEvaluatee = async (
  tx,
  { companyId, cycleId, evaluateeEmployeeId },
) => {
  let participant = await tx.evaluationCycleParticipant.findFirst({
    where: { companyId, cycleId, evaluateeEmployeeId },
  });

  if (!participant) {
    participant = await tx.evaluationCycleParticipant.create({
      data: {
        companyId,
        cycleId,
        evaluateeEmployeeId,
      },
    });
  }

  const primaryGoalAssignmentId = await recomputePrimaryGoalAssignment(tx, {
    companyId,
    participantId: participant.id,
  });

  return {
    id: participant.id,
    primaryGoalAssignmentId,
  };
};

export const syncParticipantPrimaryAfterAssignmentChange = async (
  tx,
  { companyId, cycleParticipantId },
) =>
  recomputePrimaryGoalAssignment(tx, {
    companyId,
    participantId: cycleParticipantId,
  });

export { UNIT_DELEGATED_ASSIGNMENT_SOURCE };