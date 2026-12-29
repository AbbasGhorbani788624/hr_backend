import { formatEvaluationCloseReasonNotice } from "./evaluation-close-reason-copy.js";
import { EVALUATION_ROLE_FA } from "./evaluation-notification-types.js";

const cycleName = (name) => name?.trim() || "دوره مدیریت عملکرد";
const phaseFa = { INITIAL: "آغاز دوره", DURING: "میانی", FINAL: "پایان دوره" };

export const buildAssignmentCreatedCopy = ({
  cycleLabel,
  role,
  evaluateeLabel,
  evaluatorLabel,
}) => {
  const who =
    role === "EVALUATEE"
      ? evaluateeLabel || "شما"
      : evaluatorLabel || "شما";
  return {
    title: "تخصیص جدید ارزیابی",
    body: `در دوره «${cycleName(cycleLabel)}» یک تخصیص ارزیابی جدید برای ${who} با نقش ${EVALUATION_ROLE_FA[role]} ثبت شد. از کارتابل مشارکت وارد تخصیص شوید.`,
  };
};

export const buildPhaseStartedCopy = ({
  phase,
  cycleLabel,
  role,
  relationship,
  evaluateeLabel,
}) => {
  const label = cycleName(cycleLabel);
  if (phase === "DURING") {
    return {
      title: "شروع مرحله میانی ارزیابی",
      body:
        role === "EVALUATEE"
          ? `مرحله میانی دوره «${label}» برای شما آغاز شد. در این مرحله پیگیری عملکرد و گفت‌وگو ادامه دارد.`
          : `مرحله میانی دوره «${label}» برای ارزیابی «${evaluateeLabel ?? "ارزیابی‌شونده"}» آغاز شد. تخصیص را در کارتابل باز کنید.`,
    };
  }
  const relHint =
    relationship === "TOP_DOWN"
      ? role === "EVALUATOR"
        ? "به‌عنوان ارزیاب، آماده‌سازی و ارسال فرم نهایی بر عهدهٔ شماست."
        : "نتیجه و فرم نهایی توسط ارزیاب تکمیل می‌شود؛ وضعیت را در تخصیص دنبال کنید."
      : "فرم نهایی و مهلت این مرحله را در تخصیص ببینید.";
  return {
    title: "شروع مرحله پایان دوره",
    body: `مرحله پایان دوره «${label}» برای نقش ${EVALUATION_ROLE_FA[role]} شما آغاز شد. ${relHint}`,
  };
};

export const buildGoalsApprovalPendingCopy = ({
  cycleLabel,
  evaluateeLabel,
  senderRole,
  senderLabel,
  recipientRole,
}) => {
  const sender =
    senderLabel && senderRole
      ? `${EVALUATION_ROLE_FA[senderRole]} (${senderLabel})`
      : EVALUATION_ROLE_FA[senderRole] ?? "طرف مقابل";
  const about = evaluateeLabel
    ? `ارزیابی «${evaluateeLabel}»`
    : "این تخصیص";
  return {
    title: "اهداف عملکردی منتظر تأیید شما",
    body: `${sender} در دوره «${cycleName(cycleLabel)}» برای ${about} اهداف عملکردی را برای تأیید ارسال کرده است. نقش شما: ${EVALUATION_ROLE_FA[recipientRole]}. لطفاً در مرحله آغاز دوره بررسی و تأیید کنید.`,
  };
};

export const buildGoalsApprovedByPartyCopy = ({
  cycleLabel,
  evaluateeLabel,
  approverRole,
  approverLabel,
  recipientRole,
  locked,
}) => {
  const who = approverLabel
    ? `${EVALUATION_ROLE_FA[approverRole]} (${approverLabel})`
    : EVALUATION_ROLE_FA[approverRole];
  const about = evaluateeLabel ? `ارزیابی «${evaluateeLabel}»` : "تخصیص";
  if (locked) {
    return {
      title: "قفل اهداف عملکردی",
      body: `اهداف عملکردی ${about} در دوره «${cycleName(cycleLabel)}» توسط ${who} و طرف مقابل تأیید و قفل شد.`,
    };
  }
  return {
    title: "تأیید اهداف عملکردی",
    body: `${who} اهداف ${about} در دوره «${cycleName(cycleLabel)}» را تأیید کرد. نقش شما: ${EVALUATION_ROLE_FA[recipientRole]}. ${
      recipientRole === "EVALUATOR"
        ? "اگر هنوز تأیید نکرده‌اید، لطفاً در تخصیص اقدام کنید."
        : "در صورت نیاز، تأیید شما هم در تخصیص باقی است."
    }`,
  };
};

export const buildDeadlineReminderCopy = ({
  phase,
  cycleLabel,
  role,
  evaluateeLabel,
  deadlineLabel,
  daysBefore = 1,
}) => {
  const ph = phaseFa[phase] ?? phase;
  const subject =
    role === "EVALUATOR" && evaluateeLabel
      ? `ارزیابی «${evaluateeLabel}»`
      : "تخصیص ارزیابی شما";
  const daysLabel = daysBefore === 1 ? "۱ روز" : `${daysBefore} روز`;
  return {
    title: `یادآوری مهلت مرحله ${ph}`,
    body: `${daysLabel} تا پایان مهلت مرحله ${ph} دوره «${cycleName(cycleLabel)}» برای ${subject} باقی مانده است (مهلت: ${deadlineLabel}). نقش شما: ${EVALUATION_ROLE_FA[role]}. لطفاً کارهای باقی‌مانده را در تخصیص تکمیل کنید.`,
  };
};

export const buildAssignmentExpiredParticipantCopy = ({
  cycleLabel,
  role,
  closeReason,
  closeReasonDetail,
  responsiblePartyLine,
  detailLine,
}) => {
  const reason = formatEvaluationCloseReasonNotice(
    closeReason,
    closeReasonDetail,
  );
  return {
    title: "بستن تخصیص ارزیابی",
    body: [
      `تخصیص ارزیابی شما در دوره «${cycleName(cycleLabel)}» بسته شد.`,
      `نقش شما در این تخصیص: ${EVALUATION_ROLE_FA[role]}.`,
      reason,
      responsiblePartyLine,
      detailLine,
    ]
      .filter(Boolean)
      .join(" "),
  };
};