const CLOSE_REASON_LABELS = {
  INITIAL_GOAL_AGREEMENT_EXPIRED: "پایان مهلت مرحله آغاز بدون توافق و قفل اهداف",
  PHASE_TASKS_INCOMPLETE: "تکمیل‌نشدن کارهای مرحله نهایی (مثلاً ارسال نشدن فرم)",
};

export const formatEvaluationCloseReasonNotice = (
  closeReason,
  closeReasonDetail,
) => {
  const detail = String(closeReasonDetail ?? "").trim();
  if (detail) {
    return `علت: ${detail}`;
  }
  const code = String(closeReason ?? "").trim();
  const label = CLOSE_REASON_LABELS[code];
  if (label) {
    return `علت: ${label}`;
  }
  if (code) {
    return `علت: ${code}`;
  }
  return "علت: پایان مهلت یا تکمیل‌نشدن مراحل دوره";
};