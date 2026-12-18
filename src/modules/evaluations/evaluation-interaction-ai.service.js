import { createError } from "../../errors/error.js";
import { generateEvaluationDomainStructuredOutput } from "./evaluation-domain-ai-generate.service.js";
import { markEvaluationAiRunCompleted, markEvaluationAiRunFailed } from "./evaluation-ai-run.helpers.js";

const STRUCTURED_OUTPUT_NAME = "formalize_interaction_text";
const PROMPT_VERSION = "evaluation-text-formalization-v1";
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_TOKENS = 2048;

const outputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["processedContent", "publishedContent"],
  properties: {
    processedContent: { type: "string", minLength: 1, maxLength: 8000 },
    publishedContent: { type: "string", minLength: 1, maxLength: 8000 },
  },
};

export const formalizeInteractionTextWithAi = async (
  prisma,
  {
    companyId,
    assignmentId,
    participantRole,
    rawContent,
    userId,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const aiRun = await prisma.evaluationAiRun.create({
    data: {
      companyId,
      assignmentId,
      kind: "TEXT_FORMALIZATION",
      status: "RUNNING",
      inputSnapshot: { participantRole, rawContent },
      promptVersion: PROMPT_VERSION,
      requestedById: userId,
    },
  });

  const systemPrompt = `You formalize informal workplace notes into professional Persian (Farsi) text for a 360 evaluation during-phase interaction.
- processedContent: formal version for the author to review (can reference first person if author is evaluatee/evaluator).
- publishedContent: professional version shown to the counterpart (no private venting; constructive, respectful).
Return only via ${STRUCTURED_OUTPUT_NAME}.`;

  const providerResult = await generateEvaluationDomainStructuredOutput({
    prisma,
    aiRunId: aiRun.id,
    errorProfile: "formalization",
    env,
    fetchImpl,
    timeoutMs: REQUEST_TIMEOUT_MS,
    systemPrompt,
    messages: [
      {
        role: "user",
        content: `Role: ${participantRole}\nRaw note:\n${rawContent}`,
      },
    ],
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    structuredOutput: {
      name: STRUCTURED_OUTPUT_NAME,
      description: "Formalized private and published interaction text.",
      inputSchema: outputSchema,
    },
  });

  const structured = providerResult?.structuredOutput;
  const processedContent = structured?.processedContent?.trim?.() ?? "";
  const publishedContent = structured?.publishedContent?.trim?.() ?? "";

  if (!processedContent || !publishedContent) {
    await markEvaluationAiRunFailed(prisma, aiRun.id, new Error("EMPTY_AI_OUTPUT"));
    throw createError("خروجی رسمی‌سازی نامعتبر است", 502, "FORMALIZATION_AI_EMPTY");
  }

  await markEvaluationAiRunCompleted(prisma, aiRun.id, {
    output: { processedContent, publishedContent },
    model: providerResult.providerModel ?? providerResult.model,
  });

  return {
    aiRunId: aiRun.id,
    processedContent,
    publishedContent,
  };
};