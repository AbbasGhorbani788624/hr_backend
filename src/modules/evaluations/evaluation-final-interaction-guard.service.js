import { createError } from "../../errors/error.js";
import { isDuringPhaseOpen } from "./evaluation-during-phase.js";
import { isFinalPhaseOpenForAi } from "./evaluation-final-phase.js";
import {
  assignmentRequiresExternalSubmitter,
  resolveFinalFormPolicy,
} from "./evaluation-final-form.rules.js";
import { getEvaluationResultForAssignment } from "./evaluation-result.service.js";

export const FINAL_EVALUATION_PUBLISHED_LOCKED_CODE =
  "FINAL_EVALUATION_PUBLISHED_LOCKED";

export const isFinalEvaluationResultPublished = async (
  prisma,
  { companyId, assignmentId },
) => {
  const result = await getEvaluationResultForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  return result?.status === "PUBLISHED";
};

/**
 * ارزیاب / ارزیابی‌شونده در فاز نهایی: مسدودسازی ارسال پس از انتشار نتیجه.
 */
export const assertFinalPhaseAiMessagingAllowed = async (
  prisma,
  { companyId, assignmentId, assignment, participant },
) => {
  const policy = resolveFinalFormPolicy(assignment);
  if (assignment.currentPhase !== "FINAL" || !policy.usesChatFinalForm) {
    return;
  }

  if (participant?.role === "EVALUATEE") {
    throw createError(
      "ارزیابی‌شونده در مرحله پایان دوره فقط می‌تواند گفتگو را مشاهده کند",
      403,
      "FINAL_EVALUATEE_READ_ONLY",
    );
  }

  if (participant?.role !== "EVALUATOR") {
    throw createError("دسترسی غیرمجاز", 403, "FORBIDDEN");
  }

  if (assignmentRequiresExternalSubmitter(assignment)) {
    throw createError(
      "ارزیاب خارجی باید فرم را از طریق لینک دعوت ارسال کند",
      403,
      "EXTERNAL_SUBMITTER_REQUIRED",
    );
  }

  if (!(await isFinalEvaluationResultPublished(prisma, { companyId, assignmentId }))) {
    return;
  }

  throw createError(
    "نتیجه ارزیابی نهایی منتشر شده است؛ ارسال پیام یا فرم جدید مجاز نیست",
    409,
    FINAL_EVALUATION_PUBLISHED_LOCKED_CODE,
  );
};

export const assertAssignmentAiMessagingForPhase = async (
  prisma,
  { companyId, assignmentId, assignment, participant },
  now = new Date(),
) => {
  if (assignment.status !== "ACTIVE") {
    throw createError(
      "ارسال پیام در این وضعیت تخصیص مجاز نیست",
      409,
      "ASSIGNMENT_NOT_ACTIVE",
    );
  }

  const policy = resolveFinalFormPolicy(assignment);

  if (
    isFinalPhaseOpenForAi(assignment, now) &&
    policy.usesChatFinalForm &&
    assignment.currentPhase === "FINAL"
  ) {
    await assertFinalPhaseAiMessagingAllowed(prisma, {
      companyId,
      assignmentId,
      assignment,
      participant,
    });
    return;
  }

  if (assignment.currentPhase === "INITIAL") {
    const initialPhase = assignment.phases?.find((p) => p.phase === "INITIAL");
    const initialOpen =
      initialPhase &&
      initialPhase.status !== "CLOSED" &&
      new Date(initialPhase.closesAt) >= now;
    if (initialOpen) {
      return;
    }
    throw createError(
      "مهلت مرحله اولیه به پایان رسیده است",
      409,
      "INITIAL_PHASE_CLOSED",
    );
  }

  if (assignment.currentPhase === "DURING") {
    if (isDuringPhaseOpen(assignment, now)) {
      return;
    }
    throw createError(
      "مهلت مرحله حین دوره به پایان رسیده است",
      409,
      "DURING_PHASE_CLOSED",
    );
  }

  if (assignment.currentPhase === "FINAL") {
    throw createError(
      "مهلت مرحله پایان دوره به پایان رسیده است یا گفتگوی نهایی برای این روش فعال نیست",
      409,
      "FINAL_PHASE_CLOSED",
    );
  }

  throw createError(
    "در این مرحله ارسال پیام به دستیار مجاز نیست",
    409,
    "ASSIGNMENT_AI_MESSAGING_CLOSED",
  );
};