import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import {
  assertSnapshotIsFinalEvaluation,
  validateFormSnapshotResponses,
} from "./evaluation-form-snapshot-response.validation.js";
import { assertAssignmentFinalPhaseOpen } from "./evaluation-final-phase.js";
import {
  assertInternalUserMaySubmitFinalForm,
  getFinalFormSubmitterRole,
} from "./evaluation-final-form.rules.js";
import { generateTopDownFinalFormWithAi } from "./evaluation-final-form-ai.service.js";
import { createFinalFormDraftFromSnapshot } from "./evaluation-final-bootstrap.service.js";
import {
  assertActorIsAssignmentEvaluator,
  assertInternalEmployeeEvaluator,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";
import { mapFinalFormResponse } from "./evaluation.serialization.js";
import { completeEvaluationCycleIfResolved } from "./evaluation-cycle-completion.service.js";
import { notifyParticipantsForAssignmentCompleted } from "./evaluation-participant-notify.service.js";
import { scheduleTopDownFinalEvaluationSynthesisAndPublish } from "./evaluation-top-down-final-result.service.js";
import { scheduleAssignmentAnalysisPipeline } from "./evaluation-analysis-orchestrator.service.js";

const loadFinalFormRow = async (prisma, { companyId, assignmentId }) =>
  prisma.evaluationFormResponse.findFirst({
    where: { companyId, assignmentId },
    include: {
      formSnapshot: true,
      aiRun: { select: { id: true, status: true, kind: true } },
    },
  });

const assertActorIsFinalSubmitter = async (
  prisma,
  userId,
  companyId,
  assignment,
) => {
  assertInternalUserMaySubmitFinalForm(assignment);
  assertInternalEmployeeEvaluator(assignment);
  await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);
};

export const getFinalFormForAssignment = async (
  prisma,
  { companyId, assignmentId },
) => {
  const row = await loadFinalFormRow(prisma, { companyId, assignmentId });
  if (!row) {
    return null;
  }
  return mapFinalFormResponse(row);
};

export const generateTopDownFinalForm = async (
  prisma,
  { companyId, assignmentId, userId, userPrompt, env, fetchImpl },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentFinalPhaseOpen(assignment);
  if (assignment.relationship !== "TOP_DOWN") {
    throw createError(
      "تولید AI فقط برای TOP_DOWN مجاز است",
      422,
      "FINAL_FORM_AI_NOT_APPLICABLE",
    );
  }
  await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);
  assertInternalUserMaySubmitFinalForm(assignment);
  assertInternalEmployeeEvaluator(assignment);

  const existing = await loadFinalFormRow(prisma, { companyId, assignmentId });
  if (existing?.status === "SUBMITTED") {
    throw createError("فرم نهایی ارسال شده است", 409, "FINAL_FORM_SUBMITTED");
  }
  if (existing?.status === "DRAFT") {
    return mapFinalFormResponse(existing);
  }

  const dupSnapshot = await prisma.evaluationFormSnapshot.findFirst({
    where: { companyId, assignmentId, kind: "FINAL_EVALUATION" },
  });
  if (dupSnapshot) {
    throw createError("فرم نهایی قبلاً ایجاد شده است", 409, "FINAL_FORM_ALREADY_EXISTS");
  }

  const aiResult = await generateTopDownFinalFormWithAi(prisma, {
    companyId,
    assignment,
    userId,
    userPrompt,
    env,
    fetchImpl,
  });

  const created = await prisma.$transaction(async (tx) => {
    const snapshot = await tx.evaluationFormSnapshot.create({
      data: {
        companyId,
        assignmentId,
        kind: "FINAL_EVALUATION",
        formSource: "AI_GENERATED",
        templateId: null,
        templateVersion: null,
        schema: aiResult.schema,
      },
    });

    const response = await createFinalFormDraftFromSnapshot(tx, {
      companyId,
      assignmentId,
      snapshotId: snapshot.id,
      aiRunId: aiResult.aiRunId,
      userId,
    });

    return tx.evaluationFormResponse.findFirst({
      where: { id: response.id },
      include: {
        formSnapshot: true,
        aiRun: { select: { id: true, status: true, kind: true } },
      },
    });
  });

  return mapFinalFormResponse(created);
};

export const updateFinalFormResponses = async (
  prisma,
  { companyId, assignmentId, userId, responses },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentFinalPhaseOpen(assignment);
  await assertActorIsFinalSubmitter(prisma, userId, companyId, assignment);

  const row = await loadFinalFormRow(prisma, { companyId, assignmentId });
  if (!row) {
    throw createError("فرم نهایی یافت نشد", 404, "FINAL_FORM_NOT_FOUND");
  }
  if (row.status === "SUBMITTED") {
    throw createError("پس از ارسال قابل ویرایش نیست", 409, "FINAL_FORM_SUBMITTED");
  }

  assertSnapshotIsFinalEvaluation(row.formSnapshot);
  if (row.formSnapshot.assignmentId !== assignmentId) {
    throw createError("snapshot به این تخصیص تعلق ندارد", 422, "SNAPSHOT_ASSIGNMENT_MISMATCH");
  }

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

  return mapFinalFormResponse(updated);
};

export const submitFinalForm = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    responses,
    skipTopDownAutoResultSchedule = false,
  },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentFinalPhaseOpen(assignment);
  await assertActorIsFinalSubmitter(prisma, userId, companyId, assignment);

  const row = await loadFinalFormRow(prisma, { companyId, assignmentId });
  if (!row) {
    throw createError("فرم نهایی یافت نشد", 404, "FINAL_FORM_NOT_FOUND");
  }
  if (row.status === "SUBMITTED") {
    throw createError("قبلاً ارسال شده است", 409, "FINAL_FORM_SUBMITTED");
  }

  assertSnapshotIsFinalEvaluation(row.formSnapshot);
  if (row.formSnapshot.assignmentId !== assignmentId) {
    throw createError("snapshot به این تخصیص تعلق ندارد", 422, "SNAPSHOT_ASSIGNMENT_MISMATCH");
  }

  const mergedResponses =
    responses !== undefined
      ? validateFormSnapshotResponses(row.formSnapshot.schema, responses, {
          requiredErrorCode: "FINAL_FORM_ANSWER_REQUIRED",
        })
      : validateFormSnapshotResponses(row.formSnapshot.schema, row.responses, {
          requiredErrorCode: "FINAL_FORM_ANSWER_REQUIRED",
        });

  const submitterRole = getFinalFormSubmitterRole(assignment.relationship);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const assessment = await tx.evaluationFormResponse.update({
      where: { id: row.id },
      data: {
        status: "SUBMITTED",
        responses: mergedResponses,
        submittedAt: now,
        submittedByEmployeeId:
          submitterRole === "EVALUATEE"
            ? assignment.evaluateeEmployeeId
            : assignment.evaluatorEmployeeId,
        submittedByExternalContactId: null,
      },
      include: {
        formSnapshot: true,
        aiRun: { select: { id: true, status: true, kind: true } },
      },
    });

    const assignmentCompletion = await tx.evaluationAssignment.updateMany({
      where: {
        id: assignmentId,
        companyId,
        status: "ACTIVE",
        currentPhase: "FINAL",
      },
      data: { status: "COMPLETED" },
    });
    if (assignmentCompletion.count !== 1) {
      throw createError("وضعیت تخصیص تغییر کرده است", 409, "ASSIGNMENT_NOT_ACTIVE");
    }

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_FINAL_FORM_SUBMITTED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: {
        formResponseId: row.id,
        submittedAt: now.toISOString(),
        submitterRole,
        assignmentStatus: "COMPLETED",
      },
    });

    await notifyParticipantsForAssignmentCompleted(tx, {
      companyId,
      assignmentId,
      cycleName: assignment.cycle?.name ?? null,
      evaluateeEmployeeId: assignment.evaluateeEmployeeId,
      evaluatorEmployeeId: assignment.evaluatorEmployeeId,
    });

    return assessment;
  });

  await completeEvaluationCycleIfResolved(prisma, {
    companyId,
    cycleId: assignment.cycleId,
  });

  if (assignment.relationship === "TOP_DOWN" && !skipTopDownAutoResultSchedule) {
    scheduleTopDownFinalEvaluationSynthesisAndPublish(prisma, {
      companyId,
      assignmentId,
      userId,
    });
  } else if (assignment.relationship !== "TOP_DOWN") {
    scheduleAssignmentAnalysisPipeline(prisma, {
      companyId,
      assignmentId,
      userId,
    });
  }

  return mapFinalFormResponse(updated);
};