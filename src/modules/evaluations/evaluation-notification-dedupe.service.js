import { logEvaluationAssignmentAi } from "./evaluation-assignment-ai-debug.js";

const isUniqueViolation = (error) =>
  error?.code === "P2002" ||
  String(error?.message ?? "").includes("notifications_company_user_dedupe_key");

/**
 * Creates a notification once per (company, user, dedupeKey). Swallows duplicates.
 */
export const createDedupedNotification = async (
  tx,
  {
    companyId,
    userId,
    dedupeKey,
    title,
    body,
    notificationType,
    referenceType,
    referenceId,
  },
) => {
  if (!userId || !dedupeKey) {
    return { created: false, reason: "MISSING_TARGET" };
  }

  try {
    await tx.notification.create({
      data: {
        companyId,
        userId,
        dedupeKey,
        title,
        body,
        notificationType,
        referenceType,
        referenceId,
      },
    });
    return { created: true };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { created: false, reason: "DUPLICATE" };
    }
    throw error;
  }
};

export const safeEvaluationNotify = async (
  label,
  fn,
  env = process.env,
) => {
  try {
    return await fn();
  } catch (error) {
    logEvaluationAssignmentAi(
      "evaluation_notification_failed",
      {
        label,
        message: error instanceof Error ? error.message : String(error),
        code: error?.code,
      },
      env,
    );
    return { created: false, reason: "ERROR" };
  }
};