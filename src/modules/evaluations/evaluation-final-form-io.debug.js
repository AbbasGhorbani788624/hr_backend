const DEBUG_ENV_KEYS = new Set(["1", "true", "yes", "on"]);

const isTruthyEnv = (value) =>
  DEBUG_ENV_KEYS.has(String(value ?? "").trim().toLowerCase());

export const isEvaluationFinalFormIoDebugEnabled = (env = process.env) =>
  isTruthyEnv(env.EVALUATION_FINAL_FORM_DEBUG) ||
  isTruthyEnv(env.EVALUATION_ASSIGNMENT_AI_DEBUG);

export function logEvaluationFinalFormIo(phase, payload, env = process.env) {
  if (!isEvaluationFinalFormIoDebugEnabled(env)) return;
  const line = `[evaluation-final-form-io] ${phase}`;
  try {
    console.log(line, JSON.stringify(payload, null, 2));
  } catch {
    console.log(line, payload);
  }
}

export const previewText = (value, max = 160) => {
  const text = String(value ?? "").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
};

export const summarizeFinalFormDto = (form) => {
  if (!form) return null;
  const questions = form.formSchema?.questions;
  return {
    id: form.id,
    assignmentId: form.assignmentId,
    status: form.status,
    formSnapshotId: form.formSnapshotId,
    formSource: form.formSource,
    title: form.formSchema?.title ?? null,
    questionCount: Array.isArray(questions) ? questions.length : 0,
    responseKeys: form.responses ? Object.keys(form.responses) : [],
  };
};

const readAssistantMessageText = (message) => {
  if (typeof message?.content === "string") {
    return message.content;
  }
  if (!Array.isArray(message?.content)) {
    return "";
  }
  return message.content
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n");
};

/** Mirrors openai-compatible extractJsonObject for debug diagnosis only. */
const tryExtractJsonObjectFromText = (text) => {
  const trimmed = String(text ?? "").trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
};

/**
 * Explains how provider raw body became structuredOutput (diagnostic only).
 */
export const diagnoseTopDownFinalFormProviderResult = (
  providerResult,
  expectedToolName,
) => {
  const raw = providerResult?.rawProviderResponse;
  const choice = raw?.choices?.[0];
  const message = choice?.message;
  const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
  const matchingTool = toolCalls.find(
    (item) =>
      item?.type === "function" && item?.function?.name === expectedToolName,
  );
  const argsRaw = matchingTool?.function?.arguments;

  let argumentsParseOk = null;
  let parsedFromTool = null;
  if (typeof argsRaw === "string") {
    try {
      parsedFromTool = JSON.parse(argsRaw);
      argumentsParseOk = true;
    } catch {
      argumentsParseOk = false;
    }
  } else if (argsRaw != null && typeof argsRaw === "object") {
    parsedFromTool = argsRaw;
    argumentsParseOk = true;
  } else if (matchingTool) {
    argumentsParseOk = false;
  }

  const assistantText = readAssistantMessageText(message);
  const parsedFromText = tryExtractJsonObjectFromText(assistantText);
  const structured = providerResult?.structuredOutput ?? null;
  const rawQuestions = structured?.questions;
  const questionsIsArray = Array.isArray(rawQuestions);
  const questionsIsString = typeof rawQuestions === "string";

  const emptyQuestionsReasons = [];
  if (!raw) {
    emptyQuestionsReasons.push("no_raw_provider_response_on_result");
  }
  if (!message || typeof message !== "object") {
    emptyQuestionsReasons.push("missing_or_invalid_assistant_message");
  }
  if (!toolCalls.length) {
    emptyQuestionsReasons.push("no_tool_calls_in_message");
  } else if (!matchingTool) {
    emptyQuestionsReasons.push(
      `expected_tool_not_called:${expectedToolName}`,
    );
  }
  if (matchingTool && argumentsParseOk === false) {
    emptyQuestionsReasons.push("tool_arguments_json_parse_failed");
  }
  if (!assistantText.trim()) {
    emptyQuestionsReasons.push("assistant_text_content_empty");
  } else if (!parsedFromText) {
    emptyQuestionsReasons.push("assistant_text_json_extract_failed");
  }
  if (structured == null) {
    emptyQuestionsReasons.push("adapter_returned_structured_output_null");
  } else if (questionsIsString) {
    emptyQuestionsReasons.push("structured_questions_string_not_array");
  } else if (!questionsIsArray) {
    emptyQuestionsReasons.push(
      `structured_questions_not_array:${typeof structured.questions}`,
    );
  } else if (structured.questions.length === 0) {
    emptyQuestionsReasons.push("structured_questions_empty_array");
  }
  if (choice?.finish_reason === "length") {
    emptyQuestionsReasons.push("provider_finish_reason_length_truncated");
  }

  let messageContentType = "missing";
  if (message && message.content != null) {
    if (typeof message.content === "string") {
      messageContentType = "string";
    } else if (Array.isArray(message.content)) {
      messageContentType = "array";
    } else {
      messageContentType = typeof message.content;
    }
  }

  return {
    httpStatus: providerResult?.httpStatus ?? null,
    providerModel: providerResult?.providerModel ?? providerResult?.model ?? null,
    finish_reason: choice?.finish_reason ?? null,
    has_tool_calls: toolCalls.length > 0,
    tool_call_count: toolCalls.length,
    tool_names: toolCalls
      .map((item) => item?.function?.name)
      .filter((name) => typeof name === "string" && name.length > 0),
    expected_tool_name: expectedToolName,
    expected_tool_called: Boolean(matchingTool),
    arguments_length:
      typeof argsRaw === "string"
        ? argsRaw.length
        : argsRaw != null
          ? JSON.stringify(argsRaw).length
          : 0,
    arguments_preview:
      typeof argsRaw === "string" ? previewText(argsRaw, 800) : null,
    arguments_parse_ok: argumentsParseOk,
    message_content_type: messageContentType,
    message_content_preview: previewText(assistantText, 600),
    extraction_result: {
      adapter_structured_output: structured == null
        ? null
        : {
            title: structured.title ?? null,
            questions_is_array: questionsIsArray,
            questions_is_string: questionsIsString,
            questions_string_length: questionsIsString
              ? rawQuestions.length
              : null,
            questions_length: questionsIsArray ? rawQuestions.length : null,
          },
      parsed_from_expected_tool: parsedFromTool
        ? {
            title: parsedFromTool.title ?? null,
            questions_length: Array.isArray(parsedFromTool.questions)
              ? parsedFromTool.questions.length
              : null,
          }
        : null,
      parsed_from_assistant_text: parsedFromText
        ? {
            title: parsedFromText.title ?? null,
            questions_length: Array.isArray(parsedFromText.questions)
              ? parsedFromText.questions.length
              : null,
          }
        : null,
    },
    empty_questions_reasons: emptyQuestionsReasons,
    usage: providerResult?.usage ?? null,
    raw_provider_response_preview: previewText(JSON.stringify(raw), 8000),
  };
};

export const summarizeAiMessageExchange = (result) => {
  if (!result) return null;
  const aiBlocks = result.aiMessage?.aiResponse?.blocks;
  const formBlock = Array.isArray(aiBlocks)
    ? aiBlocks.find((b) => b?.type === "form")
    : null;
  return {
    providerError: result.providerError ?? false,
    humanMessage: result.humanMessage
      ? {
          id: result.humanMessage.id,
          senderRole: result.humanMessage.senderRole,
          contentPreview: previewText(result.humanMessage.content, 200),
        }
      : null,
    aiMessage: result.aiMessage
      ? {
          id: result.aiMessage.id,
          contentPreview: previewText(result.aiMessage.content, 240),
          hasFormBlock: Boolean(formBlock),
          formPurpose:
            formBlock?.metadata?.evaluationForm?.formPurpose ?? null,
          formResponseId:
            formBlock?.metadata?.evaluationForm?.formResponseId ?? null,
          fieldCount: formBlock?.content?.fields?.length ?? null,
        }
      : null,
  };
};