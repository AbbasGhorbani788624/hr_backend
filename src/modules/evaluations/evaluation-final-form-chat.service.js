import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { assertAssignmentFinalPhaseOpen } from "./evaluation-final-phase.js";
import {
  packGenerativeUiResponseBlocks,
} from "./evaluation-assignment-ai-response-storage.js";
import {
  readOwnerRoleFromAiMessageRow,
  isAssignmentAiFormResponseContent,
} from "./evaluation-assignment-ai-form-ownership.service.js";
import { wireMessageFromStored } from "./evaluation-assignment-ai-response-storage.js";
import { parseAssignmentAiFormResponseAnswers } from "./evaluation-assignment-ai-form-response-parse.js";
import { assertActorIsAssignmentEvaluator } from "./evaluation-participation.authorization.js";
import { generateTopDownFinalForm } from "./evaluation-final-form.service.js";
import { getFinalFormForAssignment, submitFinalForm } from "./evaluation-final-form.service.js";
import { bootstrapFinalFormForAssignment } from "./evaluation-final-bootstrap.service.js";
import {
  FINAL_FORM_REQUEST_PREFIX,
  formatEmployeeDisplayName,
} from "./evaluation-assignment-ai-conversation.service.js";
import {
  logEvaluationFinalFormIo,
  previewText,
  summarizeFinalFormDto,
} from "./evaluation-final-form-io.debug.js";

export { FINAL_FORM_REQUEST_PREFIX };

export const isFinalFormRequestContent = (content) =>
  String(content ?? "")
    .trimStart()
    .startsWith(FINAL_FORM_REQUEST_PREFIX);

export const FINAL_EVALUATION_FORM_PURPOSE = "FINAL_EVALUATION";

const readFormPurposeFromAiRow = (aiRow) => {
  const wire = wireMessageFromStored(aiRow?.responseBlocks);
  if (!wire?.blocks?.length) {
    return null;
  }
  for (const block of wire.blocks) {
    if (block?.type !== "form") {
      continue;
    }
    return block?.metadata?.evaluationForm?.formPurpose ?? null;
  }
  return null;
};

export const isFinalEvaluationFormAiMessage = (aiRow) =>
  readFormPurposeFromAiRow(aiRow) === FINAL_EVALUATION_FORM_PURPOSE;

const ratingScaleSelectOptions = (config = {}) => {
  const min = Number(config.min ?? 1);
  const max = Number(config.max ?? 5);
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return [];
  }
  const options = [];
  for (let value = min; value <= max; value += 1) {
    const label =
      value === min && config.minLabel
        ? `${value} — ${config.minLabel}`
        : value === max && config.maxLabel
          ? `${value} — ${config.maxLabel}`
          : String(value);
    options.push({ value: String(value), label });
  }
  return options;
};

export const evaluationQuestionToWireField = (question) => {
  const name = String(question.id ?? "").trim();
  const label = String(question.prompt ?? "").trim();
  const required = question.required !== false;
  const config = question.config ?? {};

  if (!name || !label) {
    return null;
  }

  switch (question.questionType) {
    case "TEXT":
      return { fieldType: "textarea", name, label, required };
    case "YES_NO":
      return {
        fieldType: "select",
        name,
        label,
        required,
        options: [
          { value: "yes", label: "بله" },
          { value: "no", label: "خیر" },
        ],
      };
    case "SINGLE_CHOICE":
      return {
        fieldType: "select",
        name,
        label,
        required,
        options: (config.options ?? []).map((opt) => ({
          value: String(opt.id),
          label: String(opt.label),
        })),
      };
    case "MULTIPLE_CHOICE":
      return {
        fieldType: "select",
        name,
        label,
        required,
        description: "در صورت پشتیبانی چندگزینه‌ای در چت، مهم‌ترین گزینه را انتخاب کنید.",
        options: (config.options ?? []).map((opt) => ({
          value: String(opt.id),
          label: String(opt.label),
        })),
      };
    case "RATING_SCALE":
      return {
        fieldType: "select",
        name,
        label,
        required,
        options: ratingScaleSelectOptions(config),
      };
    default:
      return { fieldType: "text", name, label, required };
  }
};

export const buildFinalFormChatAiPayload = ({
  formRow,
  evaluateeName,
  assignmentId,
}) => {
  const schema = formRow?.formSchema;
  const questions = Array.isArray(schema?.questions) ? schema.questions : [];
  const fields = questions
    .map((q) => evaluationQuestionToWireField(q))
    .filter(Boolean);

  if (!fields.length) {
    throw createError("فرم نهایی بدون سؤال است", 422, "FINAL_FORM_EMPTY");
  }

  const submitted = formRow.status === "SUBMITTED";
  const title = String(schema?.title ?? "ارزیابی نهایی ارزیابی‌شونده").trim();
  const evaluateeLabel = evaluateeName ?? "ارزیابی‌شونده";

  const messageId = randomUUID();
  const blockId = randomUUID();

  return {
    content: submitted
      ? `فرم ارزیابی نهایی ${evaluateeLabel} ارسال شد. پاسخ‌ها در همین گفتگو ثبت شده‌اند.`
      : `فرم ارزیابی نهایی ${evaluateeLabel} آماده است. بر اساس اهداف عملکردی و معیارهای کمی توافق‌شده در آغاز دوره، عملکرد او را ارزیابی کنید.`,
    responseBlocks: packGenerativeUiResponseBlocks({
      wireMessage: {
        schemaVersion: "1.1",
        messageId,
        requestId: randomUUID(),
        status: "complete",
        blocks: [
          {
            id: blockId,
            type: "form",
            status: "complete",
            content: {
              title,
              description: `سؤالات دربارهٔ ${evaluateeLabel} است؛ شما به‌عنوان ارزیاب پاسخ می‌دهید.`,
              submitLabel: submitted ? undefined : "ارسال ارزیابی نهایی",
              fields,
            },
            metadata: {
              evaluationForm: {
                formPurpose: FINAL_EVALUATION_FORM_PURPOSE,
                ownerRole: "EVALUATOR",
                formResponseId: formRow.id,
                assignmentId,
                submitted,
                locked: submitted,
              },
            },
          },
        ],
        metadata: { createdAt: new Date().toISOString() },
      },
      legacyBlocks: [],
    }),
  };
};

const loadFinalFormRowWithSnapshot = async (prisma, { companyId, assignmentId }) =>
  getFinalFormForAssignment(prisma, { companyId, assignmentId });

export const runFinalFormFromChatMessage = async (
  prisma,
  {
    companyId,
    assignmentId,
    assignment,
    userId,
    userPrompt,
    evaluateeName,
    env,
    fetchImpl,
  },
) => {
  assertAssignmentFinalPhaseOpen(assignment);
  await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);

  logEvaluationFinalFormIo(
    "runFinalFormFromChatMessage input",
    {
      companyId,
      assignmentId,
      relationship: assignment.relationship,
      userPromptPreview: previewText(userPrompt, 200),
    },
    env,
  );

  let formRow = await loadFinalFormRowWithSnapshot(prisma, {
    companyId,
    assignmentId,
  });

  if (formRow?.status === "SUBMITTED") {
    return buildFinalFormChatAiPayload({
      formRow,
      evaluateeName,
      assignmentId,
    });
  }

  if (!formRow) {
    if (assignment.relationship === "TOP_DOWN") {
      await generateTopDownFinalForm(prisma, {
        companyId,
        assignmentId,
        userId,
        userPrompt: userPrompt?.trim() || null,
        env,
        fetchImpl,
      });
    } else {
      const boot = await bootstrapFinalFormForAssignment(prisma, {
        companyId,
        assignmentId,
        userId,
        env,
        fetchImpl,
      });
      if (boot?.skipped && boot?.reason === "NOT_IN_FINAL") {
        throw createError("مرحله پایان دوره باز نیست", 409, "FINAL_PHASE_CLOSED");
      }
      if (boot?.skipped && boot?.reason === "MISSING_FINAL_SNAPSHOT") {
        throw createError(
          "قالب فرم این روش در دوره تنظیم یا منتشر نشده است",
          422,
          "MISSING_FINAL_SNAPSHOT",
        );
      }
    }
    formRow = await loadFinalFormRowWithSnapshot(prisma, {
      companyId,
      assignmentId,
    });
  }

  if (!formRow?.formSchema) {
    throw createError("فرم نهایی یافت نشد", 404, "FINAL_FORM_NOT_FOUND");
  }

  const payload = buildFinalFormChatAiPayload({
    formRow,
    evaluateeName,
    assignmentId,
  });

  logEvaluationFinalFormIo(
    "runFinalFormFromChatMessage output",
    {
      companyId,
      assignmentId,
      form: summarizeFinalFormDto(formRow),
      aiContentPreview: previewText(payload.content, 240),
      hasResponseBlocks: Boolean(payload.responseBlocks),
    },
    env,
  );

  return payload;
};

export const trySubmitFinalFormFromChatReply = async (
  prisma,
  {
    companyId,
    assignmentId,
    assignment,
    userId,
    conversationId,
    content,
    replyToAiMessageId,
    posterRole,
  },
) => {
  const aiMessageId = String(replyToAiMessageId ?? "").trim();
  if (!aiMessageId || !isAssignmentAiFormResponseContent(content)) {
    return false;
  }

  const aiRow = await prisma.evaluationAssignmentAiMessage.findFirst({
    where: {
      id: aiMessageId,
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
    },
  });
  if (!aiRow || !isFinalEvaluationFormAiMessage(aiRow)) {
    return false;
  }

  const humanRows = await prisma.evaluationAssignmentAiMessage.findMany({
    where: {
      companyId,
      assignmentId,
      conversationId,
      senderRole: { in: ["EVALUATEE", "EVALUATOR"] },
    },
    select: { id: true, senderRole: true },
  });
  const humanById = new Map(humanRows.map((row) => [row.id, row]));
  const ownerRole = readOwnerRoleFromAiMessageRow(aiRow, humanById);
  if (ownerRole !== posterRole || ownerRole !== "EVALUATOR") {
    throw createError(
      "ارسال ارزیابی نهایی فقط برای ارزیاب مجاز است",
      403,
      "EVALUATOR_REQUIRED",
    );
  }

  const wire = wireMessageFromStored(aiRow.responseBlocks);
  const formBlock = wire?.blocks?.find(
    (b) => b?.type === "form" && b?.metadata?.evaluationForm?.formPurpose === FINAL_EVALUATION_FORM_PURPOSE,
  );
  if (formBlock?.metadata?.evaluationForm?.submitted) {
    throw createError("فرم نهایی قبلاً ارسال شده است", 409, "FINAL_FORM_SUBMITTED");
  }

  const answers = parseAssignmentAiFormResponseAnswers(content);
  await submitFinalForm(prisma, {
    companyId,
    assignmentId,
    userId,
    responses: answers,
  });

  const submittedBlocks = packGenerativeUiResponseBlocks({
    wireMessage: {
      ...wire,
      blocks: wire.blocks.map((block) => {
        if (block?.type !== "form") {
          return block;
        }
        const prior = block.metadata?.evaluationForm ?? {};
        return {
          ...block,
          content: {
            ...(block.content ?? {}),
            submitLabel: undefined,
          },
          metadata: {
            ...(block.metadata ?? {}),
            evaluationForm: {
              ...prior,
              submitted: true,
              locked: true,
            },
          },
        };
      }),
    },
    legacyBlocks: [],
  });

  await prisma.evaluationAssignmentAiMessage.update({
    where: { id: aiRow.id },
    data: { responseBlocks: submittedBlocks },
  });

  return true;
};

export async function ensureFinalFormChatAiMessage(
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    assignment,
    participants,
    userId,
  },
) {
  if (assignment.currentPhase !== "FINAL" || assignment.relationship !== "TOP_DOWN") {
    return;
  }

  const recentAi = await prisma.evaluationAssignmentAiMessage.findMany({
    where: {
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
    },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  if (recentAi.some((row) => isFinalEvaluationFormAiMessage(row))) {
    return;
  }

  const formRow = await loadFinalFormRowWithSnapshot(prisma, {
    companyId,
    assignmentId,
  });
  if (!formRow?.formSchema) {
    return;
  }

  const evaluateeName = formatEmployeeDisplayName(participants.evaluatee) ?? null;
  const payload = buildFinalFormChatAiPayload({
    formRow,
    evaluateeName,
    assignmentId,
  });

  await prisma.evaluationAssignmentAiMessage.create({
    data: {
      id: randomUUID(),
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      content: payload.content,
      responseBlocks: payload.responseBlocks,
      humanMessageId: null,
    },
  });
}