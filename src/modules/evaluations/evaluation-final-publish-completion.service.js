import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { completeEvaluationCycleIfResolved } from "./evaluation-cycle-completion.service.js";
import { notifyParticipantsForAssignmentCompleted } from "./evaluation-participant-notify.service.js";

/**
 * تکمیل تخصیص پس از انتشار موفق نتیجه نهایی (نه هنگام ارسال فرم).
 */
export const markAssignmentCompletedAfterFinalResultPublished = async (
  prisma,
  { companyId, assignmentId, userId, assignment },
) => {
  if (assignment.status === "COMPLETED") {
    return { alreadyCompleted: true };
  }
  if (assignment.status !== "ACTIVE") {
    return { skipped: true, reason: "NOT_ACTIVE" };
  }

  const now = new Date();
  const completion = await prisma.$transaction(async (tx) => {
    const updated = await tx.evaluationAssignment.updateMany({
      where: {
        id: assignmentId,
        companyId,
        status: "ACTIVE",
        currentPhase: "FINAL",
      },
      data: { status: "COMPLETED" },
    });
    if (updated.count !== 1) {
      throw createError("وضعیت تخصیص تغییر کرده است", 409, "ASSIGNMENT_NOT_ACTIVE");
    }

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_ASSIGNMENT_COMPLETED_AFTER_RESULT_PUBLISHED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { completedAt: now.toISOString() },
    });

    await notifyParticipantsForAssignmentCompleted(tx, {
      companyId,
      assignmentId,
      cycleName: assignment.cycle?.name ?? null,
      evaluateeEmployeeId: assignment.evaluateeEmployeeId,
      evaluatorEmployeeId: assignment.evaluatorEmployeeId,
    });

    return { completed: true };
  });

  await completeEvaluationCycleIfResolved(prisma, {
    companyId,
    cycleId: assignment.cycleId,
  });

  return completion;
};