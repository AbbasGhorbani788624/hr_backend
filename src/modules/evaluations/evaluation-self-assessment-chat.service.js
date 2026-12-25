import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import {
  normalizeAIResponse,
  validateAIResponse,
} from "../ai-core/content-normalizer.js";
import { packGenerativeUiResponseBlocks } from "./evaluation-assignment-ai-response-storage.js";
import {
  isAssignmentAiFormResponseContent,
  readOwnerRoleFromAiMessageRow,
} from "./evaluation-assignment-ai-form-ownership.service.js";
import { wireMessageFromStored } from "./evaluation-assignment-ai-response-storage.js";
import { parseAssignmentAiFormResponseAnswers } from "./evaluation-assignment-ai-form-response-parse.js";
import { assertActorIsAssignmentEvaluatee } from "./evaluation-participation.authorization.js";
import { evaluationQuestionToWireField } from "./evaluation-final-form-chat.service.js";
import { loadSelfAssessmentRow, submitSelfAssessment } from "./evaluation-self-assessment.service.js";
import { mapSelfAssessmentForApi } from "./evaluation-self-assessment-display.js";

export const SELF_ASSESSMENT_INITIAL_FORM_PURPOSE = "SELF_ASSESSMENT_INITIAL";

const WIRE_FORM_DESCRIPTION_MAX = 2000;

export const isSelfAssessmentInitialFormAiMessage = (aiRow) => {
  const wire = wireMessageFromStored(aiRow?.responseBlocks);
  if (!wire?.blocks?.length) {
    return false;
  }
  for (const block of wire.blocks) {
    if (block?.type !== "form") {
      continue;
    }
    return (
      block?.metadata?.evaluationForm?.formPurpose ===
      SELF_ASSESSMENT_INITIAL_FORM_PURPOSE
    );
  }
  return false;
};

const selfAssessmentRowForChat = async (prisma, { companyId, assignmentId }) => {
  const row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row?.formSnapshot?.schema) {
    return null;
  }
  return mapSelfAssessmentForApi(row, { role: "evaluatee" });
};

export const buildSelfAssessmentChatAiPayload = ({
  formRow,
  assignmentId,
}) => {
  const schema = formRow?.formSchema;
  const questions = Array.isArray(schema?.questions) ? schema.questions : [];
  const fields = questions
    .map((q, index) => evaluationQuestionToWireField(q, index))
    .filter(Boolean);

  if (!fields.length) {
    throw createError("فرم خودارزیابی بدون سؤال است", 422, "SELF_ASSESSMENT_FORM_EMPTY");
  }

  const submitted =
    formRow.displayStatus === "SUBMITTED" ||
    formRow.displayStatus === "ANALYZED" ||
    formRow.status === "SUBMITTED" ||
    formRow.status === "ANALYZED";

  const title = String(schema?.title ?? "خودارزیابی").trim();

  const messageId = randomUUID();
  const requestId = randomUUID();
  const evaluationFormMetadata = {
    formPurpose: SELF_ASSESSMENT_INITIAL_FORM_PURPOSE,
    ownerRole: "EVALUATEE",
    selfAssessmentId: formRow.id,
    assignmentId,
    submitted,
    locked: submitted,
  };

  const legacyBlocks = [
    {
      type: "form",
      title,
      ...(submitted ? {} : { submitLabel: "ارسال خودارزیابی" }),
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
      "فرم خودارزیابی برای نمایش در گفتگو معتبر نیست",
      502,
      "SELF_ASSESSMENT_FORM_WIRE_INVALID",
    );
  }

  const formBlock = normalizedWire.blocks.find(
    (block) => block.type === "form" && block.status === "complete",
  );
  if (!formBlock) {
    throw createError(
      "فرم خودارزیابی برای نمایش در گفتگو ساخته نشد",
      502,
      "SELF_ASSESSMENT_FORM_WIRE_MISSING",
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
      ? "خودارزیابی ارسال شد."
      : "فرم خودارزیابی آماده است.",
    responseBlocks: packGenerativeUiResponseBlocks({
      wireMessage: normalizedWire,
      legacyBlocks: [],
    }),
  };
};

export const trySubmitSelfAssessmentFromChatReply = async (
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
    humanMessageId,
    env,
    fetchImpl,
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
  if (!aiRow || !isSelfAssessmentInitialFormAiMessage(aiRow)) {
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
  if (ownerRole !== posterRole || ownerRole !== "EVALUATEE") {
    throw createError(
      "ارسال خودارزیابی فقط برای ارزیابی‌شونده مجاز است",
      403,
      "EVALUATEE_REQUIRED",
    );
  }

  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  const wire = wireMessageFromStored(aiRow.responseBlocks);
  const formBlock = wire?.blocks?.find(
    (b) =>
      b?.type === "form" &&
      b?.metadata?.evaluationForm?.formPurpose ===
        SELF_ASSESSMENT_INITIAL_FORM_PURPOSE,
  );
  if (formBlock?.metadata?.evaluationForm?.submitted) {
    throw createError("خودارزیابی قبلاً ارسال شده است", 409, "SELF_ASSESSMENT_SUBMITTED");
  }

  const answers = parseAssignmentAiFormResponseAnswers(content);
  await submitSelfAssessment(prisma, {
    companyId,
    assignmentId,
    userId,
    responses: answers,
    env,
    fetchImpl,
    scheduleAnalysis: false,
    analysisChatContext: conversationId
      ? {
          conversationId,
          humanMessageId: String(humanMessageId ?? "").trim() || null,
        }
      : null,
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

export async function ensureSelfAssessmentChatAiMessage(
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    assignment,
  },
) {
  if (assignment.currentPhase !== "INITIAL" && assignment.currentPhase !== "DURING") {
    return;
  }

  const locked = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "LOCKED" },
  });
  if (locked === 0) {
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
    take: 40,
  });
  if (recentAi.some((row) => isSelfAssessmentInitialFormAiMessage(row))) {
    return;
  }

  const formRow = await selfAssessmentRowForChat(prisma, {
    companyId,
    assignmentId,
  });
  if (!formRow?.formSchema) {
    return;
  }

  const payload = buildSelfAssessmentChatAiPayload({
    formRow,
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

export const loadSelfAssessmentChatFormRow = (prisma, ctx) =>
  selfAssessmentRowForChat(prisma, ctx);