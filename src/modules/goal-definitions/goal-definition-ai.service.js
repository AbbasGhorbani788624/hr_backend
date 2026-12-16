import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import {
  generateWithProvider,
  ProviderAdapterError,
  resolveProviderAdapter,
} from "../ai-studio/provider-adapters/index.js";
import {
  GOAL_DEFINITION_ACTIONS,
  assertGoalDefinitionActor,
  assertHasPerformanceSection,
} from "./goal-definition.authorization.js";
import { validateGoalDefinitionPayload } from "./goal-definition.payload.js";

const STRUCTURED_OUTPUT_NAME = "submit_performance_goals";
const MAX_GOALS = 8;
const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 4096;

const measurementTypes = new Set(["NUMERIC", "PERCENTAGE", "SCORE", "QUALITATIVE"]);
const directions = new Set(["INCREASE", "DECREASE", "MAINTAIN"]);
const dataSources = new Set(["INTERNAL", "MANAGEMENT", "SURVEY", "MANUAL", "OTHER"]);
const frequencies = new Set([
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "YEARLY",
  "END_OF_PERIOD",
]);

const goalJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["goals"],
  properties: {
    goals: {
      type: "array",
      minItems: 1,
      maxItems: MAX_GOALS,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "title",
          "description",
          "kpi",
          "measurementType",
          "weight",
          "validFrom",
          "validTo",
          "measurementFrequency",
        ],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 300 },
          description: { type: "string", minLength: 1, maxLength: 5000 },
          kpi: { type: "string", minLength: 1, maxLength: 300 },
          measurementType: {
            type: "string",
            enum: ["NUMERIC", "PERCENTAGE", "SCORE", "QUALITATIVE"],
          },
          unit: { type: ["string", "null"], maxLength: 50 },
          baselineValue: { type: ["number", "null"] },
          targetValue: { type: ["number", "null"] },
          measurementDirection: {
            type: ["string", "null"],
            enum: ["INCREASE", "DECREASE", "MAINTAIN", null],
          },
          dataSource: {
            type: ["string", "null"],
            enum: ["INTERNAL", "MANAGEMENT", "SURVEY", "MANUAL", "OTHER", null],
          },
          weight: { type: "number", minimum: 1, maximum: 100 },
          validFrom: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          validTo: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          measurementFrequency: {
            type: "string",
            enum: [
              "MONTHLY",
              "QUARTERLY",
              "HALF_YEARLY",
              "YEARLY",
              "END_OF_PERIOD",
            ],
          },
          qualitativeCriteria: {
            type: ["array", "null"],
            items: {
              type: "object",
              additionalProperties: false,
              required: ["title", "achievementLevel"],
              properties: {
                title: { type: "string", minLength: 1, maxLength: 300 },
                description: { type: ["string", "null"], maxLength: 2000 },
                achievementLevel: {
                  type: "string",
                  enum: [
                    "NOT_ACHIEVED",
                    "PARTIALLY_ACHIEVED",
                    "ACHIEVED",
                    "EXCEEDED",
                  ],
                },
              },
            },
          },
        },
      },
    },
  },
};

function defaultGoalYearRange() {
  const year = new Date().getFullYear();
  return { validFrom: `${year}-01-01`, validTo: `${year}-12-31` };
}

function authProfileForScope(companyId, scope, ownerId) {
  if (scope === "POSITION") {
    return {
      companyId,
      scope: "POSITION",
      positionId: ownerId,
      contentSource: "MANAGER",
      sections: [{ sectionType: "PERFORMANCE" }],
    };
  }
  if (scope === "JOB") {
    return {
      companyId,
      scope: "JOB",
      jobId: ownerId,
      contentSource: "MANAGER",
      sections: [{ sectionType: "PERFORMANCE" }],
    };
  }
  throw createError(
    "پیشنهاد AI فقط برای پست یا شغل مجاز است",
    400,
    "GOAL_AI_SCOPE_FORBIDDEN",
  );
}

function mapProviderError(error) {
  if (!(error instanceof ProviderAdapterError)) {
    return createError(
      "تولید پیشنهاد اهداف با خطا مواجه شد",
      502,
      "GOAL_AI_PROVIDER_ERROR",
    );
  }
  if (error.kind === "configuration") {
    return createError(
      "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
      503,
      "AI_SERVICE_NOT_CONFIGURED",
    );
  }
  if (error.kind === "rate_limit") {
    return createError(
      "محدودیت درخواست به سرویس AI؛ کمی بعد دوباره تلاش کنید",
      429,
      "AI_RATE_LIMIT",
    );
  }
  if (error.kind === "timeout") {
    return createError(
      "زمان پاسخ سرویس AI به پایان رسید",
      504,
      "AI_TIMEOUT",
    );
  }
  return createError(
    "سرویس AI در دسترس نیست یا پاسخ نامعتبر بود",
    502,
    "GOAL_AI_PROVIDER_ERROR",
  );
}

async function loadPositionContext(prisma, companyId, positionId) {
  const position = await prisma.position.findFirst({
    where: { id: positionId, companyId },
    select: {
      id: true,
      title: true,
      purpose: true,
      description: true,
      positionType: true,
      managementLevel: true,
      isManagerial: true,
      department: {
        select: { id: true, name: true, description: true, mission: true },
      },
    },
  });
  if (!position) {
    throw createError("پست سازمانی پیدا نشد", 404, "POSITION_NOT_FOUND");
  }
  return {
    ownerType: "POSITION",
    ownerTitle: position.title,
    position,
  };
}

async function loadJobContext(prisma, companyId, jobId) {
  const job = await prisma.job.findFirst({
    where: { id: jobId, companyId },
    select: {
      id: true,
      title: true,
      purpose: true,
      supplementaryDescription: true,
      employmentCategory: true,
      minimumExperience: true,
      jobFamily: { select: { name: true } },
      jobLevel: { select: { name: true, rank: true } },
      analyses: {
        where: { status: "APPROVED" },
        orderBy: { analysisVersion: "desc" },
        take: 1,
        select: {
          purpose: true,
          tasks: {
            take: 12,
            orderBy: { title: "asc" },
            select: { title: true, description: true },
          },
        },
      },
    },
  });
  if (!job) {
    throw createError("شغل پیدا نشد", 404, "JOB_NOT_FOUND");
  }
  return {
    ownerType: "JOB",
    ownerTitle: job.title,
    job,
  };
}

async function loadCompanyContext(prisma, companyId) {
  const company = await prisma.company.findFirst({
    where: { id: companyId },
    select: {
      name: true,
      mission: true,
      strategicGoals: true,
      kpi: true,
    },
  });
  return company ?? { name: null, mission: null, strategicGoals: null, kpi: null };
}

function buildSystemPrompt(scopeLabel) {
  const { validFrom, validTo } = defaultGoalYearRange();
  return `You are an HR performance management assistant for an Iranian organization.
Generate practical performance goals (اهداف عملکردی) for a ${scopeLabel} owner.

Rules:
- Write all user-facing text in Persian (Farsi).
- Prefer measurementType NUMERIC, PERCENTAGE, or SCORE; use QUALITATIVE only when necessary.
- For numeric types: include unit, measurementDirection, and targetValue.
- Weights must sum to at most 100 across all goals in the response.
- Use validFrom=${validFrom} and validTo=${validTo} unless the user asks for a different period.
- dataSource defaults to MANAGEMENT when unsure.
- source is always MANAGER (organizational goals reviewed by admin).
- Return only through the ${STRUCTURED_OUTPUT_NAME} function.`;
}

function pushContextItem(items, label, value, { multiline = false } = {}) {
  const text = value == null || String(value).trim() === "" ? null : String(value).trim();
  items.push({
    label,
    value: text,
    multiline,
    missing: text == null,
  });
}

export function buildGoalAiContextItems({
  scope,
  company,
  ownerContext,
  goalCount = 4,
  includePromptPlaceholder = true,
}) {
  const items = [];

  pushContextItem(items, "سطح مالک", scope === "POSITION" ? "پست سازمانی" : "شغل");
  pushContextItem(items, "عنوان مالک", ownerContext.ownerTitle);
  pushContextItem(items, "نام شرکت", company.name);
  pushContextItem(items, "مأموریت شرکت", company.mission, { multiline: true });
  pushContextItem(items, "اهداف راهبردی شرکت", company.strategicGoals, {
    multiline: true,
  });
  pushContextItem(items, "شاخص کلان شرکت (KPI)", company.kpi, { multiline: true });

  if (ownerContext.position) {
    const p = ownerContext.position;
    pushContextItem(items, "عنوان پست", p.title);
    pushContextItem(items, "هدف پست", p.purpose, { multiline: true });
    pushContextItem(items, "شرح پست", p.description, { multiline: true });
    pushContextItem(items, "نوع پست", p.positionType);
    pushContextItem(items, "سطح مدیریت", p.managementLevel);
    pushContextItem(items, "پست مدیریتی", p.isManagerial ? "بله" : "خیر");
    pushContextItem(items, "نام واحد", p.department?.name);
    pushContextItem(items, "هدف / ماموریت واحد", p.department?.mission, {
      multiline: true,
    });
    pushContextItem(items, "شرح واحد", p.department?.description, {
      multiline: true,
    });
  }

  if (ownerContext.job) {
    const j = ownerContext.job;
    const analysis = j.analyses?.[0];
    pushContextItem(items, "عنوان شغل", j.title);
    pushContextItem(items, "هدف شغل", j.purpose ?? analysis?.purpose, {
      multiline: true,
    });
    pushContextItem(items, "شرح تکمیلی شغل", j.supplementaryDescription, {
      multiline: true,
    });
    pushContextItem(items, "دسته استخدام", j.employmentCategory);
    if (j.minimumExperience != null) {
      pushContextItem(items, "حداقل سابقه (سال)", String(j.minimumExperience));
    }
    pushContextItem(items, "خانواده شغلی", j.jobFamily?.name);
    if (j.jobLevel?.name) {
      pushContextItem(
        items,
        "سطح شغلی",
        j.jobLevel.rank != null
          ? `${j.jobLevel.name} (رتبه ${j.jobLevel.rank})`
          : j.jobLevel.name,
      );
    }
    if (analysis?.tasks?.length) {
      const tasksText = analysis.tasks
        .map((t) => `• ${t.title}${t.description ? `: ${t.description}` : ""}`)
        .join("\n");
      pushContextItem(items, "وظایف کلیدی (حداکثر ۱۲)", tasksText, {
        multiline: true,
      });
    } else {
      pushContextItem(items, "وظایف کلیدی", null);
    }
  }

  pushContextItem(items, "تعداد هدف درخواستی", String(goalCount));
  if (includePromptPlaceholder) {
    pushContextItem(
      items,
      "دستورالعمل مدیر (پرامپت شما)",
      null,
      { multiline: true },
    );
  }

  const { validFrom, validTo } = defaultGoalYearRange();
  return {
    ownerTitle: ownerContext.ownerTitle,
    items,
    defaults: { validFrom, validTo, defaultGoalCount: goalCount },
    systemRules: [
      "متن اهداف فارسی و قابل اندازه‌گیری باشد.",
      "ترجیحاً نوع اندازه‌گیری عددی، درصدی یا امتیازی.",
      `بازه پیش‌فرض: ${validFrom} تا ${validTo}`,
      "مجموع وزن اهداف حداکثر ۱۰۰٪.",
      "خروجی فقط به‌صورت JSON ساختاریافته (بدون متن آزاد).",
    ],
  };
}

function buildUserMessage({ scope, ownerContext, company, userPrompt, goalCount }) {
  const lines = [
    `Scope: ${scope}`,
    `Owner: ${ownerContext.ownerTitle}`,
    `Company: ${company.name ?? "—"}`,
  ];
  if (company.mission) lines.push(`Mission: ${company.mission}`);
  if (company.strategicGoals) lines.push(`Strategic goals: ${company.strategicGoals}`);
  if (company.kpi) lines.push(`Company KPI: ${company.kpi}`);

  if (ownerContext.position) {
    const p = ownerContext.position;
    lines.push(`Position title: ${p.title}`);
    if (p.purpose) lines.push(`Position purpose: ${p.purpose}`);
    if (p.description) lines.push(`Position description: ${p.description}`);
    if (p.department?.name) lines.push(`Department: ${p.department.name}`);
    if (p.department?.mission) {
      lines.push(`Department mission: ${p.department.mission}`);
    }
    if (p.department?.description) {
      lines.push(`Department description: ${p.department.description}`);
    }
    lines.push(`Managerial: ${p.isManagerial ? "yes" : "no"}`);
  }

  if (ownerContext.job) {
    const j = ownerContext.job;
    const analysis = j.analyses?.[0];
    lines.push(`Job title: ${j.title}`);
    const jobPurpose = j.purpose ?? analysis?.purpose;
    if (jobPurpose) lines.push(`Job purpose: ${jobPurpose}`);
    if (j.supplementaryDescription) {
      lines.push(`Job description: ${j.supplementaryDescription}`);
    }
    if (j.jobFamily?.name) lines.push(`Job family: ${j.jobFamily.name}`);
    if (j.jobLevel?.name) lines.push(`Job level: ${j.jobLevel.name}`);
    if (analysis?.tasks?.length) {
      lines.push(
        "Key tasks:",
        ...analysis.tasks.map((t) => `- ${t.title}${t.description ? `: ${t.description}` : ""}`),
      );
    }
  }

  lines.push(`Requested goal count: about ${goalCount}`);
  if (userPrompt?.trim()) {
    lines.push(`Admin instructions: ${userPrompt.trim()}`);
  } else {
    lines.push(
      "Admin instructions: پیشنهاد اهداف عملکردی متنوع، قابل اندازه‌گیری و متناسب با نقش.",
    );
  }

  return lines.join("\n");
}

function defaultUnitForType(measurementType) {
  if (measurementType === "PERCENTAGE") return "درصد";
  if (measurementType === "SCORE") return "امتیاز از ۵";
  return "تعداد";
}

function toFormShape(raw, scope, ownerId) {
  const measurementType = measurementTypes.has(raw.measurementType)
    ? raw.measurementType
    : "NUMERIC";
  const isQualitative = measurementType === "QUALITATIVE";

  let unit = raw.unit?.trim() || null;
  if (!isQualitative && !unit) {
    unit = defaultUnitForType(measurementType);
  }

  let direction = raw.measurementDirection;
  if (!isQualitative && !directions.has(direction)) {
    direction = "INCREASE";
  }

  let dataSource = raw.dataSource;
  if (!dataSources.has(dataSource)) {
    dataSource = "MANAGEMENT";
  }

  const frequency = frequencies.has(raw.measurementFrequency)
    ? raw.measurementFrequency
    : "QUARTERLY";

  const defaults = defaultGoalYearRange();

  return {
    scope,
    ownerId,
    title: String(raw.title ?? "").trim(),
    description: String(raw.description ?? "").trim(),
    kpi: String(raw.kpi ?? "").trim(),
    measurementType,
    unit: isQualitative ? "" : (unit ?? ""),
    baselineValue:
      raw.baselineValue != null && Number.isFinite(Number(raw.baselineValue))
        ? String(raw.baselineValue)
        : "",
    targetValue:
      !isQualitative && raw.targetValue != null && Number.isFinite(Number(raw.targetValue))
        ? String(raw.targetValue)
        : "",
    measurementDirection: isQualitative ? "" : direction,
    qualitativeCriteria: isQualitative
      ? (() => {
          const rows = (raw.qualitativeCriteria ?? []).map((row, index) => ({
            localId: `ai-qc-${index}`,
            title: String(row?.title ?? "").trim(),
            description: row?.description ? String(row.description) : "",
            achievementLevel: row?.achievementLevel ?? "ACHIEVED",
          }));
          if (rows.length === 0) {
            rows.push({
              localId: "ai-qc-0",
              title: "تحقق کامل معیارهای تعریف‌شده",
              description: "",
              achievementLevel: "ACHIEVED",
            });
          }
          return rows;
        })()
      : [],
    dataSource,
    dataSourceOther: "",
    validFrom: raw.validFrom ?? defaults.validFrom,
    validTo: raw.validTo ?? defaults.validTo,
    measurementFrequency: frequency,
    weight: String(raw.weight),
    initialStatus: "DRAFT",
  };
}

function validateSuggestionForm(form) {
  const payload = {
    title: form.title,
    description: form.description,
    kpi: form.kpi,
    measurementType: form.measurementType,
    unit: form.unit || null,
    baselineValue: form.baselineValue ? Number(form.baselineValue) : null,
    targetValue: form.targetValue ? Number(form.targetValue) : null,
    measurementDirection: form.measurementDirection || null,
    qualitativeCriteria: form.qualitativeCriteria.map((row) => ({
      title: row.title,
      description: row.description || null,
      achievementLevel: row.achievementLevel,
    })),
    dataSource: form.dataSource,
    dataSourceOther: null,
    validFrom: form.validFrom,
    validTo: form.validTo,
    measurementFrequency: form.measurementFrequency,
    weight: Number(form.weight),
    source: "MANAGER",
    initialStatus: "DRAFT",
  };

  try {
    validateGoalDefinitionPayload(payload, { partial: false });
    return { valid: true, errors: null };
  } catch (error) {
    return {
      valid: false,
      errors: { form: error.message ?? "اعتبارسنجی ناموفق" },
    };
  }
}

async function authorizeGoalAiScope(prisma, companyId, scope, ownerId, actorUserId) {
  if (scope !== "POSITION" && scope !== "JOB") {
    throw createError(
      "پیشنهاد AI فقط برای پست یا شغل مجاز است",
      400,
      "GOAL_AI_SCOPE_FORBIDDEN",
    );
  }

  const authProfile = authProfileForScope(companyId, scope, ownerId);
  assertHasPerformanceSection(authProfile);
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile: authProfile,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });
}

export async function getGoalAiContext(
  prisma,
  { companyId, scope, ownerId, actorUserId, goalCount = 4 },
) {
  await authorizeGoalAiScope(prisma, companyId, scope, ownerId, actorUserId);

  const company = await loadCompanyContext(prisma, companyId);
  const ownerContext =
    scope === "POSITION"
      ? await loadPositionContext(prisma, companyId, ownerId)
      : await loadJobContext(prisma, companyId, ownerId);

  return {
    scope,
    ownerId,
    ...buildGoalAiContextItems({ scope, company, ownerContext, goalCount }),
  };
}

export async function generateGoalDefinitionsPreview(
  prisma,
  {
    companyId,
    scope,
    ownerId,
    actorUserId,
    userPrompt = "",
    goalCount = 4,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) {
  await authorizeGoalAiScope(prisma, companyId, scope, ownerId, actorUserId);

  const company = await loadCompanyContext(prisma, companyId);
  const ownerContext =
    scope === "POSITION"
      ? await loadPositionContext(prisma, companyId, ownerId)
      : await loadJobContext(prisma, companyId, ownerId);

  const boundedCount = Math.min(Math.max(Number(goalCount) || 4, 2), MAX_GOALS);
  const scopeLabel = scope === "POSITION" ? "organizational position (پست)" : "job (شغل)";

  const { adapter, config } = resolveProviderAdapter(env);

  let providerResult;
  try {
    providerResult = await generateWithProvider(
      adapter,
      config,
      {
        systemPrompt: buildSystemPrompt(scopeLabel),
        messages: [
          {
            role: "user",
            content: buildUserMessage({
              scope,
              ownerContext,
              company,
              userPrompt,
              goalCount: boundedCount,
            }),
          },
        ],
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        structuredOutput: {
          name: STRUCTURED_OUTPUT_NAME,
          description: "Submit an array of performance goal definitions for HR review.",
          inputSchema: goalJsonSchema,
        },
      },
      { fetchImpl, timeoutMs: REQUEST_TIMEOUT_MS },
    );
  } catch (error) {
    throw mapProviderError(error);
  }

  const structured = providerResult?.structuredOutput;
  const goals = Array.isArray(structured?.goals) ? structured.goals : null;
  if (!goals?.length) {
    throw createError(
      "مدل پاسخی با ساختار اهداف برنگرداند",
      502,
      "GOAL_AI_INVALID_RESPONSE",
    );
  }

  const suggestions = goals.slice(0, MAX_GOALS).map((raw) => {
    const id = randomUUID();
    const form = toFormShape(raw, scope, ownerId);
    const validation = validateSuggestionForm(form);
    return {
      id,
      form,
      valid: validation.valid,
      validationMessage: validation.errors?.form ?? null,
    };
  });

  const totalWeight = suggestions.reduce(
    (sum, row) => sum + (Number(row.form.weight) || 0),
    0,
  );

  const context = buildGoalAiContextItems({
    scope,
    company,
    ownerContext,
    goalCount: boundedCount,
    includePromptPlaceholder: false,
  });

  return {
    scope,
    ownerId,
    ownerTitle: ownerContext.ownerTitle,
    context: {
      ...context,
      userPromptSent: userPrompt?.trim() || null,
    },
    suggestions,
    meta: {
      totalWeight,
      weightWithinBudget: totalWeight <= 100,
      model: providerResult.model ?? config.model,
    },
  };
}