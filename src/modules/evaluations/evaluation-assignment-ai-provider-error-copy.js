/** Display fallback when provider invoke fails (also excluded from model history). */
export const EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE =
  "دریافت پاسخ از هوش مصنوعی با خطا مواجه شد. پیام شما ذخیره شده است؛ لطفاً بعداً دوباره تلاش کنید.";

export const isEvaluationAssignmentAiProviderErrorContent = (content) => {
  const trimmed = String(content ?? "").trim();
  return trimmed === EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE;
};