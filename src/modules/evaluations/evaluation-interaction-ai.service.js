import { createError } from "../../errors/error.js";
import {
  generateWithProvider,
  ProviderAdapterError,
  resolveProviderAdapter,
} from "../ai-studio/provider-adapters/index.js";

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

const mapProviderError = (error) => {
  if (!(error instanceof ProviderAdapterError)) {
    return createError("رسمی‌سازی متن با خطا مواجه شد", 502, "FORMALIZATION_AI_ERROR");
  }
  if (error.kind === "configuration") {
    return createError(
      "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
      503,
      "AI_SERVICE_NOT_CONFIGURED",
    );
  }
  return createError("سرویس AI در دسترس نیست", 502, "FORMALIZATION_AI_ERROR");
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

  const { adapter, config } = resolveProviderAdapter(env);

  const systemPrompt = `You formalize informal workplace notes into professional Persian (Farsi) text for a 360 evaluation during-phase interaction.
- processedContent: formal version for the author to review (can reference first person if author is evaluatee/evaluator).
- publishedContent: professional version shown to the counterpart (no private venting; constructive, respectful).
Return only via ${STRUCTURED_OUTPUT_NAME}.`;

  let providerResult;
  try {
    providerResult = await generateWithProvider(
      adapter,
      config,
      {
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
      },
      { fetchImpl, timeoutMs: REQUEST_TIMEOUT_MS },
    );
  } catch (error) {
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: {
        status: "FAILED",
        error: error instanceof Error ? error.message : "AI_ERROR",
      },
    });
    throw mapProviderError(error);
  }

  const structured = providerResult?.structuredOutput;
  const processedContent = structured?.processedContent?.trim?.() ?? "";
  const publishedContent = structured?.publishedContent?.trim?.() ?? "";

  if (!processedContent || !publishedContent) {
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "FAILED", error: "EMPTY_AI_OUTPUT" },
    });
    throw createError("خروجی رسمی‌سازی نامعتبر است", 502, "FORMALIZATION_AI_EMPTY");
  }

  await prisma.evaluationAiRun.update({
    where: { id: aiRun.id },
    data: {
      status: "COMPLETED",
      output: { processedContent, publishedContent },
      model: config.model ?? null,
    },
  });

  return {
    aiRunId: aiRun.id,
    processedContent,
    publishedContent,
  };
};