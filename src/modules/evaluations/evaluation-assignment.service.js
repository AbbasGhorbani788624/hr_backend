import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";
import { assertEvaluationAssignmentReader } from "./evaluation.authorization.js";
import { assertCycleOpenForAssignments } from "./evaluation-cycle.validation.js";
import {
  assertAssignmentCancelAllowed,
  assertAssignmentHasNoRecordedResults,
  assertAssignmentPatchAllowed,
} from "./evaluation-assignment.validation.js";

const assignmentSelect = {
  id: true,
  companyId: true,
  cycleId: true,
  evaluatorEmployeeId: true,
  evaluateeEmployeeId: true,
  evaluationDirection: true,
  evaluatorPositionAssignmentId: true,
  evaluateePositionAssignmentId: true,
  status: true,
  weight: true,
  snapshot: true,
  assignedAt: true,
  completedAt: true,
};

export const createEvaluationAssignment = async (
  prisma,
  { companyId, cycleId, actorUserId, payload },
) => {
  const cycle = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
    select: { id: true, companyId: true, status: true },
  });
  assertCycleOpenForAssignments(cycle);

  for (const employeeId of [
    payload.evaluatorEmployeeId,
    payload.evaluateeEmployeeId,
  ]) {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, companyId, company: { isActive: true } },
      select: { id: true },
    });
    if (!employee) {
      throw createError("کارمند در این شرکت پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
    }
  }

  return prisma.evaluationAssignment.create({
    data: {
      companyId,
      cycleId,
      evaluatorEmployeeId: payload.evaluatorEmployeeId,
      evaluateeEmployeeId: payload.evaluateeEmployeeId,
      evaluationDirection: payload.evaluationDirection,
      evaluatorPositionAssignmentId: payload.evaluatorPositionAssignmentId ?? null,
      evaluateePositionAssignmentId: payload.evaluateePositionAssignmentId ?? null,
      weight: payload.weight ?? null,
      status: payload.status ?? "PENDING",
    },
  });
};

export const getEvaluationAssignment = async (
  prisma,
  { companyId, assignmentId, actorUserId },
) => {
  const row = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      cycle: {
        select: {
          id: true,
          name: true,
          companyId: true,
          startDate: true,
          endDate: true,
          status: true,
        },
      },
    },
  });

  if (!row) {
    throw createError("تخصیص ارزیابی پیدا نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  await assertEvaluationAssignmentReader(prisma, {
    userId: actorUserId,
    companyId,
    assignment: row,
  });

  return row;
};

export const patchEvaluationAssignment = async (
  prisma,
  { companyId, assignmentId, userId, patch, ipAddress = null },
) => {
  return prisma.$transaction(async (tx) => {
    const current = await tx.evaluationAssignment.findFirst({
      where: { id: assignmentId, companyId },
      select: assignmentSelect,
    });
    assertAssignmentPatchAllowed(current, patch);
    await assertAssignmentHasNoRecordedResults(tx, assignmentId);

    const updated = await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        ...(hasOwn(patch, "weight") ? { weight: patch.weight } : {}),
        ...(hasOwn(patch, "status") ? { status: patch.status } : {}),
      },
      select: assignmentSelect,
    });

    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        action: "EVALUATION_ASSIGNMENT_UPDATED",
        entityType: "EVALUATION_ASSIGNMENT",
        entityId: assignmentId,
        oldValues: {
          status: current.status,
          weight: current.weight?.toString?.() ?? current.weight,
        },
        newValues: {
          status: updated.status,
          weight: updated.weight?.toString?.() ?? updated.weight,
        },
        ipAddress,
      },
    });

    return updated;
  });
};

export const cancelEvaluationAssignment = async (
  prisma,
  { companyId, assignmentId, userId, reason = null, ipAddress = null },
) => {
  return prisma.$transaction(async (tx) => {
    const current = await tx.evaluationAssignment.findFirst({
      where: { id: assignmentId, companyId },
      select: assignmentSelect,
    });
    assertAssignmentCancelAllowed(current);
    await assertAssignmentHasNoRecordedResults(tx, assignmentId);

    const updated = await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: { status: "CANCELLED" },
      select: assignmentSelect,
    });

    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        action: "EVALUATION_ASSIGNMENT_CANCELLED",
        entityType: "EVALUATION_ASSIGNMENT",
        entityId: assignmentId,
        oldValues: { status: current.status },
        newValues: { status: "CANCELLED", reason },
        ipAddress,
      },
    });

    return updated;
  });
};