import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import {
  assertSnapshotIsFinalEvaluation,
  validateFormSnapshotResponses,
} from "./evaluation-form-snapshot-response.validation.js";
import { assertAssignmentFinalPhaseOpen } from "./evaluation-final-phase.js";
import { mapFinalFormResponse } from "./evaluation.serialization.js";
import { scheduleFinalEvaluationAnalysisAndPublish } from "./evaluation-analysis-orchestrator.service.js";
import { isFinalEvaluationResultPublished } from "./evaluation-final-interaction-guard.service.js";

/** userId for evaluationAiRun.requestedById — grant issuer (company admin) or fallback admin. */
export const resolveExternalFinalAnalysisPipelineUserId = async (
  prisma,
  { grant, companyId },
) => {
  if (grant?.createdById) {
    return grant.createdById;
  }
  const adminAssignment = await prisma.userCompanyRole.findFirst({
    where: {
      companyId,
      company: { is: { isActive: true } },
      role: { is: { companyId: null, code: "COMPANY_ADMIN" } },
    },
    select: { userId: true },
    orderBy: { id: "asc" },
  });
  if (adminAssignment?.userId) {
    return adminAssignment.userId;
  }
  throw createError(
    "کاربر مسئول اجرای تحلیل نهایی برای ارسال خارجی یافت نشد",
    500,
    "EXTERNAL_ANALYSIS_ACTOR_MISSING",
  );
};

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

  if (
    await isFinalEvaluationResultPublished(prisma, {
      companyId: assignment.companyId,
      assignmentId: assignment.id,
    })
  ) {
    throw createError(
      "نتیجه ارزیابی نهایی منتشر شده است؛ ارسال مجدد فرم مجاز نیست",
      409,
      "FINAL_EVALUATION_PUBLISHED_LOCKED",
    );
  }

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

    await writeAuditLog(tx, {
      companyId: assignment.companyId,
      userId: grant.createdById ?? null,
      action: "EVALUATION_FINAL_FORM_SUBMITTED_EXTERNAL",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignment.id,
      newValues: {
        formResponseId: row.id,
        externalContactId: externalContact.id,
        grantId: grant.id,
        submittedAt: now.toISOString(),
      },
    });

    return form;
  });

  const pipelineUserId = await resolveExternalFinalAnalysisPipelineUserId(
    prisma,
    { grant, companyId: assignment.companyId },
  );
  scheduleFinalEvaluationAnalysisAndPublish(prisma, {
    companyId: assignment.companyId,
    assignmentId: assignment.id,
    userId: pipelineUserId,
  });

  return {
    assignmentId: assignment.id,
    externalContactId: externalContact.id,
    finalForm: mapFinalFormResponse(updated),
  };
};