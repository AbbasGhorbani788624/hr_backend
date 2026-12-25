import { randomUUID } from "node:crypto";
import {
  normalizeAIResponse,
  validateAIResponse,
} from "../ai-core/content-normalizer.js";
import { packGenerativeUiResponseBlocks } from "./evaluation-assignment-ai-response-storage.js";
import { formatSelfAssessmentAnalysisChatContent } from "./evaluation-self-assessment-analysis-chat.service.js";
import { truncateForGenerativeUiString } from "./evaluation-final-form-chat.service.js";

const GOAL_CHART_LABEL_MAX = 48;

const shortenGoalLabel = (title, index) => {
  const trimmed = String(title ?? "").trim();
  if (trimmed) {
    return truncateForGenerativeUiString(trimmed, GOAL_CHART_LABEL_MAX);
  }
  return `هدف ${index + 1}`;
};

export const extractGoalRatingRowsFromSchema = (schema, responses) => {
  const questions = Array.isArray(schema?.questions) ? schema.questions : [];
  const answers =
    responses && typeof responses === "object" ? responses : {};

  return questions
    .filter(
      (q) =>
        q?.questionType === "RATING_SCALE" &&
        String(q?.metadata?.goalId ?? "").trim(),
    )
    .map((question, index) => {
      const raw = answers[question.id];
      const score = Number(raw);
      if (!Number.isFinite(score)) {
        return null;
      }
      const title =
        String(question.metadata?.goalTitle ?? "").trim() ||
        String(question.prompt ?? "").trim();
      return {
        goal: shortenGoalLabel(title, index),
        score,
      };
    })
    .filter(Boolean);
};

export const buildGoalAlignedAnalysisGenerativePayload = ({
  heading,
  analysis,
  schema,
  responses,
}) => {
  const prose = formatSelfAssessmentAnalysisChatContent(analysis);
  const ratingRows = extractGoalRatingRowsFromSchema(schema, responses);

  const blocks = [
    {
      type: "text",
      content: `## ${heading}\n\n${prose}`,
    },
  ];

  if (ratingRows.length) {
    blocks.push({
      type: "chart",
      chartType: "bar",
      title: "امتیاز اهداف عملکردی",
      description:
        "مقایسهٔ سطوح انتخاب‌شده برای هر هدف (مقیاس ۱ تا ۵).",
      data: ratingRows,
      xKey: "goal",
      yKey: "score",
    });
  }

  if (Array.isArray(analysis?.strengths) && analysis.strengths.length) {
    blocks.push({
      type: "table",
      title: "نقاط قوت",
      columns: [
        { key: "item", label: "مورد", type: "string" },
      ],
      rows: analysis.strengths.map((item) => ({
        item: String(item),
      })),
    });
  }

  if (Array.isArray(analysis?.growthAreas) && analysis.growthAreas.length) {
    blocks.push({
      type: "table",
      title: "حوزه‌های رشد",
      columns: [
        { key: "item", label: "مورد", type: "string" },
      ],
      rows: analysis.growthAreas.map((item) => ({
        item: String(item),
      })),
    });
  }

  const messageId = randomUUID();
  const requestId = randomUUID();
  const normalizedWire = normalizeAIResponse(
    { structuredOutput: { blocks } },
    { messageId, requestId },
  );
  const issues = validateAIResponse(normalizedWire);
  if (issues.length) {
    return {
      content: `تحلیل خودارزیابی\n\n${prose}`,
      responseBlocks: null,
    };
  }

  return {
    content: `تحلیل خودارزیابی\n\n${prose}`,
    responseBlocks: packGenerativeUiResponseBlocks({
      wireMessage: normalizedWire,
      legacyBlocks: [],
    }),
  };
};

export const buildFinalGoalEvaluationGenerativePayload = ({
  report,
  schema,
  responses,
}) => {
  const title = report?.title ?? "نتیجه ارزیابی نهایی";
  const lines = [
    `## ${title}`,
    "",
    report?.executiveSummary ?? report?.summary ?? "",
    "",
  ];
  if (report?.overallNarrative) {
    lines.push(report.overallNarrative, "");
  }

  const prose = lines.join("\n").trim();
  const ratingRows = extractGoalRatingRowsFromSchema(schema, responses);

  const blocks = [{ type: "text", content: prose }];

  if (ratingRows.length) {
    blocks.push({
      type: "chart",
      chartType: "bar",
      title: "امتیاز ارزیابی نهایی بر اساس اهداف",
      data: ratingRows,
      xKey: "goal",
      yKey: "score",
    });
  }

  if (Array.isArray(report?.strengths) && report.strengths.length) {
    blocks.push({
      type: "table",
      title: "نقاط قوت",
      columns: [{ key: "item", label: "مورد", type: "string" }],
      rows: report.strengths.map((item) => ({ item: String(item) })),
    });
  }

  if (
    Array.isArray(report?.developmentAreas) &&
    report.developmentAreas.length
  ) {
    blocks.push({
      type: "table",
      title: "زمینه‌های توسعه",
      columns: [{ key: "item", label: "مورد", type: "string" }],
      rows: report.developmentAreas.map((item) => ({ item: String(item) })),
    });
  }

  const messageId = randomUUID();
  const requestId = randomUUID();
  const normalizedWire = normalizeAIResponse(
    { structuredOutput: { blocks } },
    { messageId, requestId },
  );
  const issues = validateAIResponse(normalizedWire);
  if (issues.length) {
    return { content: prose, responseBlocks: null };
  }

  return {
    content: prose,
    responseBlocks: packGenerativeUiResponseBlocks({
      wireMessage: normalizedWire,
      legacyBlocks: [],
    }),
  };
};