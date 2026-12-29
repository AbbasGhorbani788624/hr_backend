import { createHash } from "node:crypto";
import { createError } from "../../errors/error.js";
import { generateDomainStructuredOutput } from "../ai-core/domain-structured-generate.service.js";
import {
  markEvaluationAiRunCompleted,
  markEvaluationAiRunFailed,
} from "./evaluation-ai-run.helpers.js";
import { mapEvaluationProviderError } from "./evaluation-ai-provider-errors.js";
import { HORIZON_DAY_BOUNDS, HORIZON_LABELS_FA } from "./evaluation-development-plan.horizon.js";
import { calendarTodayIso } from "../../utils/dates.js";
import { normalizeDevelopmentPlanContent } from "./evaluation-development-plan-content.js";

const NARRATIVE_PROMPT_VERSION = "evaluation-development-plan-narrative-v1";
const ACTIONS_PROMPT_VERSION = "evaluation-development-plan-actions-v3";
const REQUEST_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_TOKENS = 8192;

const narrativeJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "summary", "focusAreas", "overallRecommendations"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
    summary: { type: "string", minLength: 1, maxLength: 8000 },
    focusAreas: {
      type: "array",
      minItems: 1,
      maxItems: 8,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "rationale", "suggestedActivities"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 500 },
          rationale: { type: "string", minLength: 1, maxLength: 3000 },
          suggestedActivities: {
            type: "array",
            minItems: 1,
            maxItems: 6,
            items: { type: "string", minLength: 1, maxLength: 2000 },
          },
        },
      },
    },
    overallRecommendations: {
      type: "array",
      minItems: 1,
      maxItems: 10,
      items: { type: "string", minLength: 1, maxLength: 2000 },
    },
  },
};

const actionsJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["actions"],
  properties: {
    actions: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "description", "prerequisiteIndex", "startOffsetDays", "durationDays"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 400 },
          description: { type: "string", minLength: 1, maxLength: 4000 },
          prerequisiteIndex: {
            anyOf: [{ type: "null" }, { type: "integer", minimum: 0, maximum: 11 }],
          },
          startOffsetDays: { type: "integer", minimum: 0, maximum: 730 },
          durationDays: { type: "integer", minimum: 1, maximum: 180 },
        },
      },
    },
  },
};

const coercePrerequisiteIndex = (value) => {
  if (value == null || value === "") {
    return null;
  }
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return null;
};

const coerceActionItem = (item) => {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return null;
  }
  const title = String(
    item.title ?? item.name ?? item.actionTitle ?? item.label ?? "",
  ).trim();
  const description = String(
    item.description ??
      item.details ??
      item.how ??
      item.executionNotes ??
      item.summary ??
      "",
  ).trim();
  const startOffsetDays = Math.max(0, Number(item.startOffsetDays ?? item.startOffset ?? 0) || 0);
  const durationDays = Math.max(
    1,
    Number(item.durationDays ?? item.duration ?? item.lengthDays ?? 7) || 7,
  );
  if (!title || !description) {
    return null;
  }
  return {
    title,
    description,
    prerequisiteIndex: coercePrerequisiteIndex(
      item.prerequisiteIndex ?? item.prerequisite ?? item.dependsOnIndex,
    ),
    startOffsetDays,
    durationDays,
  };
};

const unwrapActionsEnvelope = (raw) => {
  if (raw == null) {
    return null;
  }
  if (typeof raw === "string") {
    try {
      return unwrapActionsEnvelope(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  if (typeof raw !== "object") {
    return null;
  }
  let record = raw;
  for (let depth = 0; depth < 5; depth += 1) {
    if (record == null || typeof record !== "object" || Array.isArray(record)) {
      return null;
    }
    if (
      record.structuredOutput &&
      typeof record.structuredOutput === "object" &&
      !Array.isArray(record.structuredOutput)
    ) {
      record = record.structuredOutput;
      continue;
    }
    if (record.arguments && typeof record.arguments === "object") {
      record = record.arguments;
      continue;
    }
    if (record.function?.arguments != null) {
      const args = record.function.arguments;
      if (typeof args === "string") {
        try {
          record = JSON.parse(args);
        } catch {
          return null;
        }
      } else {
        record = args;
      }
      continue;
    }
    const list =
      (Array.isArray(record.actions) && record.actions) ||
      (Array.isArray(record.items) && record.items) ||
      (Array.isArray(record.developmentActions) && record.developmentActions) ||
      null;
    if (list) {
      return { actions: list };
    }
    break;
  }
  return record;
};

export const normalizeActionsStructuredOutput = (raw) => {
  const envelope = unwrapActionsEnvelope(raw);
  if (!envelope || !Array.isArray(envelope.actions)) {
    return null;
  }
  const actions = envelope.actions.map(coerceActionItem).filter(Boolean);
  if (actions.length === 0) {
    return null;
  }
  return { actions };
};

const hashPayload = (payload) =>
  createHash("sha256").update(JSON.stringify(payload)).digest("hex");

const addCalendarDays = (isoDate, days) => {
  const base = new Date(`${isoDate}T12:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
};

export const resolveActionDateRange = ({
  startOffsetDays,
  durationDays,
  horizon,
  anchorIso = calendarTodayIso(),
}) => {
  const bounds = HORIZON_DAY_BOUNDS[horizon];
  if (!bounds) {
    throw createError("بازه زمانی نامعتبر است", 422, "INVALID_HORIZON");
  }

  let startOffset = Math.max(0, Number(startOffsetDays) || 0);
  let duration = Math.max(1, Number(durationDays) || 7);

  const endOffset = startOffset + duration - 1;
  if (endOffset > bounds.maxDays) {
    duration = Math.max(1, bounds.maxDays - startOffset);
  }
  if (startOffset > bounds.maxDays) {
    startOffset = Math.max(0, bounds.maxDays - duration);
  }

  const startDate = addCalendarDays(anchorIso, startOffset);
  const endDate = addCalendarDays(anchorIso, startOffset + duration - 1);
  return { startDate, endDate };
};

export const generateDevelopmentPlanNarrative = async (
  prisma,
  { companyId, assignmentId, userId, publishedSnapshot, env, fetchImpl },
) => {
  const inputSnapshot = {
    assignmentId,
    publishedSnapshot,
    capturedAt: new Date().toISOString(),
  };
  const idempotencyKey = `dev-plan-narrative:${assignmentId}:${hashPayload({
    version: NARRATIVE_PROMPT_VERSION,
    input: inputSnapshot,
  })}`;

  let aiRun = await prisma.evaluationAiRun.findFirst({
    where: { companyId, idempotencyKey },
  });

  if (!aiRun) {
    aiRun = await prisma.evaluationAiRun.create({
      data: {
        companyId,
        assignmentId,
        kind: "DEVELOPMENT_PLAN_NARRATIVE",
        status: "RUNNING",
        inputSnapshot,
        idempotencyKey,
        promptVersion: NARRATIVE_PROMPT_VERSION,
        requestedById: userId,
      },
    });
  } else if (aiRun.status === "COMPLETED" && aiRun.output) {
    return { aiRun, output: aiRun.output, cached: true };
  } else if (aiRun.status === "RUNNING") {
    return { aiRun, output: null, inProgress: true };
  } else {
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "RUNNING", error: null, output: null, inputSnapshot },
    });
  }

  const systemPrompt = `You are an HR development coach writing in Persian (Farsi).
Create an individual development plan narrative AFTER a finalized performance evaluation synthesis.
Do not invent scores or alter evaluation facts. Base recommendations on strengths, developmentAreas, and narratives in publishedSnapshot.
Output JSON only.`;

  try {
    const { structuredOutput, model } = await generateDomainStructuredOutput({
      systemPrompt,
      messages: [
        {
          role: "user",
          content: JSON.stringify(inputSnapshot),
        },
      ],
      structuredOutput: {
        name: "individual_development_plan_narrative",
        description: "Individual development plan narrative in Persian.",
        inputSchema: narrativeJsonSchema,
      },
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      timeoutMs: REQUEST_TIMEOUT_MS,
      env,
      fetchImpl,
    });

    if (!structuredOutput) {
      throw createError("خروجی برنامه توسعه خالی بود", 502, "DEVELOPMENT_PLAN_EMPTY");
    }

    await markEvaluationAiRunCompleted(prisma, aiRun.id, {
      output: structuredOutput,
      model,
    });

    return {
      aiRun: await prisma.evaluationAiRun.findFirst({ where: { id: aiRun.id } }),
      output: structuredOutput,
      cached: false,
    };
  } catch (error) {
    await markEvaluationAiRunFailed(
      prisma,
      aiRun.id,
      mapEvaluationProviderError(error, "developmentPlan"),
    );
    throw error;
  }
};

export const generateDevelopmentPlanActions = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    planContent,
    contextNotes,
    horizon,
    env,
    fetchImpl,
  },
) => {
  const bounds = HORIZON_DAY_BOUNDS[horizon];
  const horizonLabel = HORIZON_LABELS_FA[horizon] ?? horizon;
  const planNarrative =
    normalizeDevelopmentPlanContent(planContent) ?? planContent ?? null;

  const inputSnapshot = {
    assignmentId,
    planNarrative,
    contextNotes,
    horizon,
    horizonLabelFa: horizonLabel,
    horizonMinDays: bounds.minDays,
    horizonMaxDays: bounds.maxDays,
    anchorDate: calendarTodayIso(),
  };

  const idempotencyKey = `dev-plan-actions:${assignmentId}:${hashPayload({
    version: ACTIONS_PROMPT_VERSION,
    input: inputSnapshot,
  })}`;

  let aiRun = await prisma.evaluationAiRun.findFirst({
    where: { companyId, idempotencyKey },
  });

  if (!aiRun) {
    aiRun = await prisma.evaluationAiRun.create({
      data: {
        companyId,
        assignmentId,
        kind: "DEVELOPMENT_PLAN_ACTIONS",
        status: "RUNNING",
        inputSnapshot,
        idempotencyKey,
        promptVersion: ACTIONS_PROMPT_VERSION,
        requestedById: userId,
      },
    });
  } else if (aiRun.status === "COMPLETED" && aiRun.output) {
    const stalePrompt =
      aiRun.promptVersion && aiRun.promptVersion !== ACTIONS_PROMPT_VERSION;
    const cachedOutput = stalePrompt
      ? null
      : normalizeActionsStructuredOutput(aiRun.output);
    if (cachedOutput) {
      return { aiRun, output: cachedOutput, cached: true };
    }
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "RUNNING", output: null, error: null },
    });
  } else if (aiRun.status === "RUNNING") {
    return { aiRun, output: null, inProgress: true };
  } else if (aiRun.status === "FAILED") {
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "RUNNING", output: null, error: null },
    });
  }

  const systemPrompt = `You are an HR action planner writing in Persian (Farsi).
Convert planNarrative (title, summary, focusAreas, overallRecommendations) into concrete, measurable development actions.
Produce at least 3 actions when the plan has multiple focus areas; each action needs a clear title and execution description with success criteria.
Respect horizon window: for every action, startOffsetDays + durationDays - 1 must be <= horizonMaxDays (anchorDate is day 0).
Use contextNotes when prioritizing or scoping activities.
prerequisiteIndex is the 0-based index of a prior action, or null when there is no dependency.
Call the provided function with a non-empty actions array — never return an empty list.
Output JSON only via the function tool.`;

  try {
    const { structuredOutput, model } = await generateDomainStructuredOutput({
      systemPrompt,
      messages: [
        {
          role: "user",
          content: JSON.stringify(inputSnapshot),
        },
      ],
      structuredOutput: {
        name: "individual_development_plan_actions",
        description:
          "Concrete development actions with schedules for the selected horizon.",
        inputSchema: actionsJsonSchema,
      },
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      timeoutMs: REQUEST_TIMEOUT_MS,
      env,
      fetchImpl,
    });

    let actionsOutput = normalizeActionsStructuredOutput(structuredOutput);
    if (!actionsOutput) {
      actionsOutput = normalizeActionsStructuredOutput(
        structuredOutput?.arguments ?? structuredOutput,
      );
    }
    if (!actionsOutput) {
      throw createError("اقدامات تولیدشده خالی بود", 502, "DEVELOPMENT_ACTIONS_EMPTY");
    }

    await markEvaluationAiRunCompleted(prisma, aiRun.id, {
      output: actionsOutput,
      model,
    });

    return {
      aiRun: await prisma.evaluationAiRun.findFirst({ where: { id: aiRun.id } }),
      output: actionsOutput,
      cached: false,
    };
  } catch (error) {
    await markEvaluationAiRunFailed(
      prisma,
      aiRun.id,
      mapEvaluationProviderError(error, "developmentPlan"),
    );
    throw error;
  }
};