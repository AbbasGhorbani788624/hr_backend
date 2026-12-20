import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import {
  assertSnapshotIsFinalEvaluation,
  validateFormSnapshotResponses,
} from "./evaluation-form-snapshot-response.validation.js";
import { assertAssignmentFinalPhaseOpen } from "./evaluation-final-phase.js";
import { mapFinalFormResponse } from "./evaluation.serialization.js";
import { completeEvaluationCycleIfResolved } from "./evaluation-cycle-completion.service.js";
import { notifyParticipantsForAssignmentCompleted } from "./evaluation-participant-notify.service.js";

const loadFinalFormRow = async (prisma, { companyId, assignmentId }) =>
  prisma.evaluationFormResponse.findFirst({
    where: { companyId, assignmentId },
    include: {
      formSnapshot: true,
      aiRun: { select: { id: true, status: true, kind: true } },
    },
  });

export const getFinalFormForExternalContext = async (prisma, { context }) => {
  const { assignment, externalContact } = context;
  assertAssignmentFinalPhaseOpen(assignment);

  const row = await loadFinalFormRow(prisma, {
    companyId: assignment.companyId,
    assignmentId: assignment.id,
  });
  if (!row) {
    return null;
  }

  return {
    assignmentId: assignment.id,
    relationship: assignment.relationship,
    externalContact: {
      id: externalContact.id,
      displayName: externalContact.displayName,
    },
    finalForm: mapFinalFormResponse(row),
  };
};

export const updateFinalFormResponsesForExternalContext = async (
  prisma,
  { context, responses },
) => {
  const { assignment, externalContact, grant } = context;
  assertAssignmentFinalPhaseOpen(assignment);

  const row = await loadFinalFormRow(prisma, {
    companyId: assignment.companyId,
    assignmentId: assignment.id,
  });
  if (!row) {
    throw createError("فرم نهایی یافت نشد", 404, "FINAL_FORM_NOT_FOUND");
  }
  if (row.status === "SUBMITTED") {
    throw createError("پس از ارسال قابل ویرایش نیست", 409, "FINAL_FORM_SUBMITTED");
  }

  assertSnapshotIsFinalEvaluation(row.formSnapshot);
  const normalized = validateFormSnapshotResponses(row.formSnapshot.schema, responses, {
    requiredErrorCode: "FINAL_FORM_ANSWER_REQUIRED",
  });

  const updated = await prisma.evaluationFormResponse.update({
    where: { id: row.id },
    data: { responses: normalized },
    include: {
      formSnapshot: true,
      aiRun: { select: { id: true, status: true, kind: true } },
    },
  });

  return {
    assignmentId: assignment.id,
    externalContactId: externalContact.id,
    grantId: grant.id,
    finalForm: mapFinalFormResponse(updated),
  };
};

export const submitFinalFormForExternalContext = async (
  prisma,
  { context, responses },
) => {
  const { assignment, externalContact, grant } = context;
  assertAssignmentFinalPhaseOpen(assignment);

  const row = await loadFinalFormRow(prisma, {
    companyId: assignment.companyId,
    assignmentId: assignment.id,
  });
  if (!row) {
    throw createError("فرم نهایی یافت نشد", 404, "FINAL_FORM_NOT_FOUND");
  }
  if (row.status === "SUBMITTED") {
    throw createError("قبلاً ارسال شده است", 409, "FINAL_FORM_SUBMITTED");
  }

  assertSnapshotIsFinalEvaluation(row.formSnapshot);
  const mergedResponses =
    responses !== undefined
      ? validateFormSnapshotResponses(row.formSnapshot.schema, responses, {
          requiredErrorCode: "FINAL_FORM_ANSWER_REQUIRED",
        })
      : validateFormSnapshotResponses(row.formSnapshot.schema, row.responses, {
          requiredErrorCode: "FINAL_FORM_ANSWER_REQUIRED",
        });

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const form = await tx.evaluationFormResponse.update({
      where: { id: row.id },
      data: {
        status: "SUBMITTED",
        responses: mergedResponses,
        submittedAt: now,
        submittedByEmployeeId: null,
        submittedByExternalContactId: externalContact.id,
      },
      include: {
        formSnapshot: true,
        aiRun: { select: { id: true, status: true, kind: true } },
      },
    });

    const assignmentCompletion = await tx.evaluationAssignment.updateMany({
      where: {
        id: assignment.id,
        companyId: assignment.companyId,
        status: "ACTIVE",
        currentPhase: "FINAL",
      },
      data: { status: "COMPLETED" },
    });
    if (assignmentCompletion.count !== 1) {
      throw createError("وضعیت تخصیص تغییر کرده است", 409, "ASSIGNMENT_NOT_ACTIVE");
    }

    await writeAuditLog(tx, {
      companyId: assignment.companyId,
      userId: null,
      action: "EVALUATION_FINAL_FORM_SUBMITTED_EXTERNAL",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignment.id,
      newValues: {
        formResponseId: row.id,
        externalContactId: externalContact.id,
        grantId: grant.id,
        submittedAt: now.toISOString(),
        assignmentStatus: "COMPLETED",
      },
    });

    await notifyParticipantsForAssignmentCompleted(tx, {
      companyId: assignment.companyId,
      assignmentId: assignment.id,
      cycleName: assignment.cycle?.name ?? null,
      evaluateeEmployeeId: assignment.evaluateeEmployeeId,
      evaluatorEmployeeId: assignment.evaluatorEmployeeId,
    });

    return form;
  });

  await completeEvaluationCycleIfResolved(prisma, {
    companyId: assignment.companyId,
    cycleId: assignment.cycleId,
  });

  return {
    assignmentId: assignment.id,
    externalContactId: externalContact.id,
    finalForm: mapFinalFormResponse(updated),
  };
};