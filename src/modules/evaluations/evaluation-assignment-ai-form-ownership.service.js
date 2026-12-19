import { createError } from "../../errors/error.js";
import { wireMessageFromStored } from "./evaluation-assignment-ai-response-storage.js";

const FORM_RESPONSE_PREFIX = "پاسخ‌های فرم «";

export const isAssignmentAiFormResponseContent = (content) =>
  String(content ?? "").trimStart().startsWith(FORM_RESPONSE_PREFIX);

const collectFormBlocksFromWire = (wire) => {
  if (!wire?.blocks || !Array.isArray(wire.blocks)) {
    return [];
  }
  return wire.blocks.filter((block) => {
    if (block?.type !== "form") {
      return false;
    }
    const fields = block.content?.fields ?? block.fields;
    return Array.isArray(fields) && fields.length > 0;
  });
};

export const aiMessageHasCollectableForm = (row) => {
  const wire = wireMessageFromStored(row?.responseBlocks);
  return collectFormBlocksFromWire(wire).length > 0;
};

export const readOwnerRoleFromAiMessageRow = (row, humanById = new Map()) => {
  const wire = wireMessageFromStored(row?.responseBlocks);
  for (const block of collectFormBlocksFromWire(wire)) {
    const owner = block?.metadata?.evaluationForm?.ownerRole;
    if (owner === "EVALUATEE" || owner === "EVALUATOR") {
      return owner;
    }
  }
  if (row?.humanMessageId) {
    const human = humanById.get(row.humanMessageId);
    if (human?.senderRole === "EVALUATEE" || human?.senderRole === "EVALUATOR") {
      return human.senderRole;
    }
  }
  return null;
};

export const stampFormOwnerOnPackedBlocks = (packedBlocks, ownerRole) => {
  if (
    !packedBlocks ||
    typeof packedBlocks !== "object" ||
    (ownerRole !== "EVALUATEE" && ownerRole !== "EVALUATOR")
  ) {
    return packedBlocks;
  }
  const wire = packedBlocks.wireMessage;
  if (!wire?.blocks?.length) {
    return packedBlocks;
  }
  let touched = false;
  const blocks = wire.blocks.map((block) => {
    if (block?.type !== "form") {
      return block;
    }
    const fields = block.content?.fields ?? block.fields;
    if (!Array.isArray(fields) || !fields.length) {
      return block;
    }
    touched = true;
    const prior = block.metadata?.evaluationForm ?? {};
    return {
      ...block,
      metadata: {
        ...(block.metadata && typeof block.metadata === "object"
          ? block.metadata
          : {}),
        evaluationForm: {
          ...prior,
          ownerRole,
        },
      },
    };
  });
  if (!touched) {
    return packedBlocks;
  }
  return {
    ...packedBlocks,
    wireMessage: {
      ...wire,
      blocks,
    },
  };
};

export const assertAssignmentAiFormResponseAllowed = async (
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    posterRole,
    replyToAiMessageId,
  },
) => {
  if (posterRole !== "EVALUATEE" && posterRole !== "EVALUATOR") {
    throw createError("ارسال پاسخ فرم مجاز نیست", 403, "FORBIDDEN");
  }
  const aiMessageId = String(replyToAiMessageId ?? "").trim();
  if (!aiMessageId) {
    throw createError(
      "شناسهٔ پیام فرم برای ارسال پاسخ ساختاری لازم است",
      422,
      "ASSIGNMENT_AI_FORM_REPLY_TARGET_REQUIRED",
    );
  }

  const [aiRow, humanRows] = await Promise.all([
    prisma.evaluationAssignmentAiMessage.findFirst({
      where: {
        id: aiMessageId,
        companyId,
        assignmentId,
        conversationId,
        senderRole: "AI",
      },
    }),
    prisma.evaluationAssignmentAiMessage.findMany({
      where: {
        companyId,
        assignmentId,
        conversationId,
        senderRole: { in: ["EVALUATEE", "EVALUATOR"] },
      },
      select: { id: true, senderRole: true },
    }),
  ]);

  if (!aiRow) {
    throw createError(
      "پیام فرم دستیار یافت نشد",
      404,
      "ASSIGNMENT_AI_FORM_MESSAGE_NOT_FOUND",
    );
  }
  if (!aiMessageHasCollectableForm(aiRow)) {
    throw createError(
      "این پیام شامل فرم قابل تکمیل نیست",
      409,
      "ASSIGNMENT_AI_FORM_NOT_COLLECTABLE",
    );
  }

  const humanById = new Map(humanRows.map((row) => [row.id, row]));
  const ownerRole = readOwnerRoleFromAiMessageRow(aiRow, humanById);
  if (!ownerRole) {
    throw createError(
      "مالک فرم از روی دادهٔ سرور مشخص نشد",
      409,
      "ASSIGNMENT_AI_FORM_OWNER_UNKNOWN",
    );
  }
  const wire = wireMessageFromStored(aiRow.responseBlocks);
  for (const block of collectFormBlocksFromWire(wire)) {
    if (block?.metadata?.evaluationForm?.submitted || block?.metadata?.evaluationForm?.locked) {
      throw createError("این فرم قبلاً ارسال شده است", 409, "FINAL_FORM_SUBMITTED");
    }
  }
  if (ownerRole !== posterRole) {
    throw createError(
      "تکمیل یا ارسال این فرم فقط برای شخصی که فرم برای او تولید شده مجاز است",
      403,
      "ASSIGNMENT_AI_FORM_NOT_OWNER",
    );
  }
};