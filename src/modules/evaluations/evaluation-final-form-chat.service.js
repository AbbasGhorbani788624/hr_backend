import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { assertAssignmentFinalPhaseOpen } from "./evaluation-final-phase.js";
import {
  normalizeAIResponse,
  validateAIResponse,
} from "../ai-core/content-normalizer.js";
import {
  packGenerativeUiResponseBlocks,
} from "./evaluation-assignment-ai-response-storage.js";
import {
  readOwnerRoleFromAiMessageRow,
  isAssignmentAiFormResponseContent,
} from "./evaluation-assignment-ai-form-ownership.service.js";
import { wireMessageFromStored } from "./evaluation-assignment-ai-response-storage.js";
import { parseAssignmentAiFormResponseAnswers } from "./evaluation-assignment-ai-form-response-parse.js";
import {
  assertActorIsAssignmentEvaluatee,
  assertActorIsAssignmentEvaluator,
} from "./evaluation-participation.authorization.js";
import {
  getFinalFormSubmitterRole,
  resolveFinalFormPolicy,
} from "./evaluation-final-form.rules.js";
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
import { STANDARD_EVALUATION_RATING_LABELS } from "./evaluation-goal-scale.validation.js";
import { buildGoalRatingWireField } from "./evaluation-goal-form-wire.service.js";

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

const WIRE_FIELD_LABEL_MAX = 200;
const WIRE_FIELD_DESCRIPTION_MAX = 2000;
const WIRE_OPTION_LABEL_MAX = 200;
const WIRE_PLACEHOLDER_MAX = 500;
const WIRE_FORM_DESCRIPTION_MAX = 2000;

export const truncateForGenerativeUiString = (text, max) => {
  const trimmed = String(text ?? "").trim();
  if (!trimmed || trimmed.length <= max) {
    return trimmed;
  }
  return `${trimmed.slice(0, Math.max(0, max - 1))}…`;
};

export const extractGoalTitleFromPrompt = (prompt) => {
  const trimmed = String(prompt ?? "").trim();
  const match = /^هدف:\s*(.+)$/m.exec(trimmed);
  if (!match?.[1]) {
    return "";
  }
  return truncateForGenerativeUiString(match[1].trim(), WIRE_FIELD_LABEL_MAX);
};

export const shortWireFieldLabel = (prompt, questionIndex, question = null) => {
  const metaTitle = String(question?.metadata?.goalTitle ?? "").trim();
  if (metaTitle) {
    return truncateForGenerativeUiString(metaTitle, WIRE_FIELD_LABEL_MAX);
  }
  const goalTitle = extractGoalTitleFromPrompt(prompt);
  if (goalTitle) {
    return goalTitle;
  }
  const trimmed = String(prompt ?? "").trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.length <= WIRE_FIELD_LABEL_MAX) {
    return trimmed;
  }
  const firstLine = trimmed.split(/\n/)[0]?.trim() ?? "";
  if (firstLine) {
    return truncateForGenerativeUiString(firstLine, WIRE_FIELD_LABEL_MAX);
  }
  return `سؤال ${questionIndex + 1}`;
};

const withFieldPromptDescription = (field, prompt, label) => {
  const trimmed = String(prompt ?? "").trim();
  if (!trimmed || trimmed === label) {
    return field;
  }
  return {
    ...field,
    description: truncateForGenerativeUiString(
      trimmed,
      WIRE_FIELD_DESCRIPTION_MAX,
    ),
  };
};

const mapSelectOptions = (options) =>
  (options ?? []).map((opt) => ({
    value: String(opt.id),
    label: truncateForGenerativeUiString(String(opt.label ?? ""), WIRE_OPTION_LABEL_MAX),
  }));

const ratingScaleOptionText = (numericValue, textLabel, config, min, max) => {
  const trimmed = String(textLabel ?? "").trim();
  if (trimmed) {
    return truncateForGenerativeUiString(
      `${numericValue} — ${trimmed}`,
      WIRE_OPTION_LABEL_MAX,
    );
  }
  if (numericValue === min && config.minLabel) {
    return truncateForGenerativeUiString(
      `${numericValue} — ${String(config.minLabel).trim()}`,
      WIRE_OPTION_LABEL_MAX,
    );
  }
  if (numericValue === max && config.maxLabel) {
    return truncateForGenerativeUiString(
      `${numericValue} — ${String(config.maxLabel).trim()}`,
      WIRE_OPTION_LABEL_MAX,
    );
  }
  const standard = STANDARD_EVALUATION_RATING_LABELS[numericValue];
  if (standard) {
    return truncateForGenerativeUiString(
      `${numericValue} — ${standard}`,
      WIRE_OPTION_LABEL_MAX,
    );
  }
  return String(numericValue);
};

const ratingScaleSelectOptions = (config = {}) => {
  const levels = Array.isArray(config.levels) ? config.levels : null;
  const min = Number(config.min ?? 1);
  const max = Number(config.max ?? 5);

  if (levels && levels.length >= 2) {
    return levels
      .map((level) => {
        const rawValue = level?.value ?? level?.score;
        const numericValue = Number(rawValue);
        if (!Number.isInteger(numericValue)) {
          return null;
        }
        const value = String(numericValue);
        const label = ratingScaleOptionText(
          numericValue,
          level?.label,
          config,
          min,
          max,
        );
        return { value, label };
      })
      .filter(Boolean);
  }

  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return [];
  }
  const options = [];
  for (let value = min; value <= max; value += 1) {
    options.push({
      value: String(value),
      label: ratingScaleOptionText(value, "", config, min, max),
    });
  }
  return options;
};

const withPromptPlaceholder = (field, prompt, shortLabel) => {
  const trimmed = String(prompt ?? "").trim();
  if (!trimmed || trimmed === shortLabel) {
    return field;
  }
  if (field.fieldType !== "text" && field.fieldType !== "textarea") {
    return field;
  }
  return {
    ...field,
    placeholder: truncateForGenerativeUiString(trimmed, WIRE_PLACEHOLDER_MAX),
  };
};

export const evaluationQuestionToWireField = (question, questionIndex = 0) => {
  const name = String(question.id ?? "").trim();
  const prompt = String(question.prompt ?? "").trim();
  const label = shortWireFieldLabel(prompt, questionIndex, question);
  const required = question.required !== false;
  const config = question.config ?? {};

  if (!name || !label) {
    return null;
  }

  switch (question.questionType) {
    case "TEXT":
      return withFieldPromptDescription(
        withPromptPlaceholder(
          { fieldType: "textarea", name, label, required },
          prompt,
          label,
        ),
        prompt,
        label,
      );
    case "YES_NO":
      return withFieldPromptDescription(
        withPromptPlaceholder(
          {
            fieldType: "select",
            name,
            label,
            required,
            options: [
              { value: "yes", label: "بله" },
              { value: "no", label: "خیر" },
            ],
          },
          prompt,
          label,
        ),
        prompt,
        label,
      );
    case "SINGLE_CHOICE":
      return withFieldPromptDescription(
        withPromptPlaceholder(
          {
            fieldType: "select",
            name,
            label,
            required,
            options: mapSelectOptions(config.options),
          },
          prompt,
          label,
        ),
        prompt,
        label,
      );
    case "MULTIPLE_CHOICE":
      return withFieldPromptDescription(
        withPromptPlaceholder(
          {
            fieldType: "select",
            name,
            label,
            required,
            options: mapSelectOptions(config.options),
          },
          prompt,
          label,
        ),
        prompt,
        label,
      );
    case "RATING_SCALE": {
      if (String(question.metadata?.goalId ?? "").trim()) {
        const goalField = buildGoalRatingWireField(question, questionIndex);
        if (goalField) {
          return goalField;
        }
      }
      const options = ratingScaleSelectOptions(config);
      if (!options.length) {
        return null;
      }
      return withFieldPromptDescription(
        withPromptPlaceholder(
          { fieldType: "select", name, label, required, options },
          prompt,
          label,
        ),
        prompt,
        label,
      );
    }
    default:
      return withFieldPromptDescription(
        withPromptPlaceholder(
          { fieldType: "text", name, label, required },
          prompt,
          label,
        ),
        prompt,
        label,
      );
  }
};

export const buildFinalFormQuestionsOutlineText = (questions) =>
  questions
    .map((question, index) => {
      const prompt = String(question.prompt ?? "").trim();
      return prompt ? `${index + 1}. ${prompt}` : null;
    })
    .filter(Boolean)
    .join("\n\n");

export const buildFinalFormChatAiPayload = ({
  formRow,
  evaluateeName,
  assignmentId,
  ownerRole = "EVALUATOR",
}) => {
  const schema = formRow?.formSchema;
  const questions = Array.isArray(schema?.questions) ? schema.questions : [];
  const fields = questions
    .map((q, index) => evaluationQuestionToWireField(q, index))
    .filter(Boolean);

  if (!fields.length) {
    throw createError("فرم نهایی بدون سؤال است", 422, "FINAL_FORM_EMPTY");
  }

  const submitted = formRow.status === "SUBMITTED";
  const title = String(schema?.title ?? "ارزیابی نهایی ارزیابی‌شونده").trim();
  const evaluateeLabel = evaluateeName ?? "ارزیابی‌شونده";
  const hasMultipleChoice = questions.some(
    (q) => q.questionType === "MULTIPLE_CHOICE",
  );
  const formDescription = truncateForGenerativeUiString(
    [
      ownerRole === "EVALUATEE"
        ? "برای هر هدف عملکردی قفل‌شده، سطح عملکرد خود را با همان مقیاس توافق‌شده انتخاب کنید."
        : `سؤالات دربارهٔ ${evaluateeLabel} است؛ شما به‌عنوان ارزیاب پاسخ می‌دهید.`,
      "متن کامل هر سؤال در بلوک متنی بالای فرم آمده است.",
      ownerRole === "EVALUATEE"
        ? "فیلد توضیح تکمیلی در پایان فرم بخشی از همین ارزیابی نهایی است و اختیاری است."
        : null,
      hasMultipleChoice
        ? "برای سؤالات چندگزینه‌ای، مهم‌ترین گزینه را انتخاب کنید."
        : null,
    ]
      .filter(Boolean)
      .join(" "),
    WIRE_FORM_DESCRIPTION_MAX,
  );

  const messageId = randomUUID();
  const requestId = randomUUID();
  const questionsOutline = buildFinalFormQuestionsOutlineText(questions);
  const evaluationFormMetadata = {
    formPurpose: FINAL_EVALUATION_FORM_PURPOSE,
    ownerRole,
    formResponseId: formRow.id,
    assignmentId,
    submitted,
    locked: submitted,
  };

  const legacyBlocks = [
    ...(questionsOutline
      ? [
          {
            type: "text",
            content: `راهنمای سؤالات ارزیابی نهایی:\n\n${questionsOutline}`,
          },
        ]
      : []),
    {
      type: "form",
      title,
      description: formDescription,
      ...(submitted
        ? {}
        : {
            submitLabel:
              ownerRole === "EVALUATEE"
                ? "ارسال ارزیابی نهایی"
                : "ارسال ارزیابی نهایی",
          }),
      fields,
    },
  ];

  const normalizedWire = normalizeAIResponse(
    { structuredOutput: { blocks: legacyBlocks } },
    { messageId, requestId },
  );
  const validationIssues = validateAIResponse(normalizedWire);
  if (validationIssues.length) {
    throw createError(
      "فرم نهایی برای نمایش در گفتگو معتبر نیست",
      502,
      "FINAL_FORM_WIRE_INVALID",
    );
  }

  const formBlock = normalizedWire.blocks.find(
    (block) => block.type === "form" && block.status === "complete",
  );
  if (!formBlock) {
    throw createError(
      "فرم نهایی برای نمایش در گفتگو ساخته نشد",
      502,
      "FINAL_FORM_WIRE_MISSING",
    );
  }
  formBlock.metadata = {
    ...(formBlock.metadata && typeof formBlock.metadata === "object"
      ? formBlock.metadata
      : {}),
    evaluationForm: evaluationFormMetadata,
  };

  return {
    content: submitted
      ? `فرم ارزیابی نهایی ${evaluateeLabel} ارسال شد. پاسخ‌ها در همین گفتگو ثبت شده‌اند.`
      : `فرم ارزیابی نهایی ${evaluateeLabel} آماده است. بر اساس اهداف عملکردی و معیارهای کمی توافق‌شده در آغاز دوره، عملکرد او را ارزیابی کنید.`,
    responseBlocks: packGenerativeUiResponseBlocks({
      wireMessage: normalizedWire,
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
  const policy = resolveFinalFormPolicy(assignment);
  if (!policy.usesChatFinalForm || policy.formStrategy !== "GOAL_DERIVED") {
    throw createError(
      "فرم نهایی این تخصیص از گفتگو پشتیبانی نمی‌کند",
      422,
      "FINAL_FORM_CHAT_NOT_APPLICABLE",
    );
  }
  const submitterRole = getFinalFormSubmitterRole(assignment);
  if (submitterRole === "EVALUATEE") {
    await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);
  } else {
    await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);
  }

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
      ownerRole: submitterRole,
    });
  }

  if (!formRow) {
    if (policy.formStrategy === "GOAL_DERIVED") {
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
    ownerRole: submitterRole,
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
  const expectedSubmitter = getFinalFormSubmitterRole(assignment);
  if (
    ownerRole !== posterRole ||
    ownerRole !== expectedSubmitter ||
    (posterRole !== "EVALUATEE" && posterRole !== "EVALUATOR")
  ) {
    throw createError(
      expectedSubmitter === "EVALUATEE"
        ? "ارسال ارزیابی نهایی فقط برای ارزیابی‌شونده مجاز است"
        : "ارسال ارزیابی نهایی فقط برای ارزیاب مجاز است",
      403,
      expectedSubmitter === "EVALUATEE" ? "EVALUATEE_REQUIRED" : "EVALUATOR_REQUIRED",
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
    skipTopDownAutoResultSchedule: true,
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
  const policy = resolveFinalFormPolicy(assignment);
  if (assignment.currentPhase !== "FINAL" || !policy.usesChatFinalForm) {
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
    ownerRole: getFinalFormSubmitterRole(assignment),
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