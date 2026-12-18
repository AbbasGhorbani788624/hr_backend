import { createError } from "../../errors/error.js";
import { ProviderAdapterError } from "../ai-core/domain-structured-generate.service.js";

const PROFILES = {
  goal: {
    genericMessage: "تولید پیشنهاد اهداف با خطا مواجه شد",
    genericCode: "EVAL_GOAL_AI_PROVIDER_ERROR",
    providerMessage: "سرویس AI در دسترس نیست یا پاسخ نامعتبر بود",
    configMessage: "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
    rateLimit: {
      message: "محدودیت درخواست به سرویس AI؛ کمی بعد دوباره تلاش کنید",
      code: "AI_RATE_LIMIT",
    },
    timeout: {
      message: "زمان پاسخ سرویس AI به پایان رسید",
      code: "AI_TIMEOUT",
    },
  },
  selfAssessmentForm: {
    genericMessage: "تولید فرم خودارزیابی با خطا مواجه شد",
    genericCode: "SELF_ASSESSMENT_AI_ERROR",
    providerMessage: "سرویس AI در دسترس نیست یا پاسخ نامعتبر بود",
    configMessage: "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
  },
  selfAssessmentAnalysis: {
    genericMessage: "تحلیل خودارزیابی با خطا مواجه شد",
    genericCode: "SELF_ASSESSMENT_ANALYSIS_ERROR",
    providerMessage: "سرویس AI در تحلیل خودارزیابی در دسترس نبود",
    configMessage: "سرویس هوش مصنوعی پیکربندی نشده است",
  },
  finalForm: {
    genericMessage: "تولید فرم نهایی با خطا مواجه شد",
    genericCode: "FINAL_FORM_AI_ERROR",
    providerMessage: "سرویس AI در دسترس نیست یا پاسخ نامعتبر بود",
    configMessage: "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
  },
  analysisAgents: {
    genericMessage: "تحلیل AI با خطا مواجه شد",
    genericCode: "EVALUATION_ANALYSIS_AI_ERROR",
    providerMessage: "سرویس AI در دسترس نیست",
    configMessage: "سرویس هوش مصنوعی پیکربندی نشده است",
  },
  formalization: {
    genericMessage: "رسمی‌سازی متن با خطا مواجه شد",
    genericCode: "FORMALIZATION_AI_ERROR",
    providerMessage: "سرویس AI در دسترس نیست",
    configMessage: "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
  },
};

export const mapEvaluationProviderError = (error, profileKey = "selfAssessmentForm") => {
  const profile = PROFILES[profileKey] ?? PROFILES.selfAssessmentForm;
  if (!(error instanceof ProviderAdapterError)) {
    return createError(profile.genericMessage, 502, profile.genericCode);
  }
  if (error.kind === "configuration") {
    return createError(profile.configMessage, 503, "AI_SERVICE_NOT_CONFIGURED");
  }
  if (profileKey === "goal" && error.kind === "rate_limit") {
    return createError(
      profile.rateLimit.message,
      429,
      profile.rateLimit.code,
    );
  }
  if (profileKey === "goal" && error.kind === "timeout") {
    return createError(profile.timeout.message, 504, profile.timeout.code);
  }
  return createError(profile.providerMessage, 502, profile.genericCode);
};