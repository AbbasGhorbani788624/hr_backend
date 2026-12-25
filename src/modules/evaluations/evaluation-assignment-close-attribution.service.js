import { EVALUATION_ROLE_FA } from "./evaluation-notification-types.js";
import { formatEmployeeDisplayName } from "./evaluation-assignment-ai-conversation.service.js";

const roleFa = (role) => EVALUATION_ROLE_FA[role] ?? role;

/**
 * Human-readable attribution for assignment closure (expiry / incomplete).
 */
export const buildAssignmentCloseAttribution = ({
  assignment,
  closeReason,
  evaluateeLabel,
  evaluatorLabel,
  selfAssessmentSubmitted = false,
}) => {
  if (closeReason === "INITIAL_GOAL_AGREEMENT_EXPIRED") {
    const submitted = Boolean(assignment?.goalsSubmittedForAgreementAt);
    const evaluateeOk = Boolean(assignment?.evaluateeGoalsApprovedAt);
    const evaluatorOk = Boolean(assignment?.evaluatorGoalsApprovedAt);
    const adminOk = Boolean(assignment?.companyAdminGoalsApprovedAt);

    if (!submitted) {
      return {
        responsiblePartyLine:
          "مسئول اصلی تأخیر: ارزیاب — اهداف عملکردی برای توافق ارسال نشد.",
        detailLine:
          "برای جلوگیری از بسته‌شدن تخصیص، ارزیاب باید پس از پیشنهاد هوش مصنوعی، اهداف را برای توافق ارسال می‌کرد.",
      };
    }
    if (!evaluatorOk && !adminOk && !evaluateeOk) {
      return {
        responsiblePartyLine: `مسئول تأخیر: ${roleFa("EVALUATEE")} (${evaluateeLabel ?? "—"})، ${roleFa("EVALUATOR")} (${evaluatorLabel ?? "—"}) و مدیرعامل — هیچ‌کدام اهداف را تأیید نکردند.`,
        detailLine:
          "پس از ارسال اهداف برای توافق، تأیید ارزیاب، مدیرعامل و ارزیابی‌شونده تا پایان مهلت مرحله آغاز لازم بود.",
      };
    }
    if (!evaluatorOk) {
      return {
        responsiblePartyLine: `مسئول تأخیر: ${roleFa("EVALUATOR")}${evaluatorLabel ? ` (${evaluatorLabel})` : ""} — تأیید اهداف انجام نشد.`,
        detailLine: "اهداف برای توافق ارسال شده بود؛ تأیید ارزیاب تا پایان مهلت انجام نشد.",
      };
    }
    if (!adminOk) {
      return {
        responsiblePartyLine: "مسئول تأخیر: مدیر شرکت — تأیید اهداف انجام نشد.",
        detailLine:
          "ارزیاب اهداف را تأیید کرده بود؛ تأیید مدیر شرکت تا پایان مهلت مرحله آغاز انجام نشد و تخصیص بسته شد.",
      };
    }
    if (!evaluateeOk) {
      return {
        responsiblePartyLine: `مسئول تأخیر: ${roleFa("EVALUATEE")}${evaluateeLabel ? ` (${evaluateeLabel})` : ""} — تأیید اهداف انجام نشد.`,
        detailLine:
          "ارزیاب و مدیرعامل تأیید کرده بودند؛ تأیید ارزیابی‌شونده تا پایان مهلت انجام نشد.",
      };
    }
    if (!selfAssessmentSubmitted) {
      return {
        responsiblePartyLine: `مسئول تأخیر: ${roleFa("EVALUATEE")}${evaluateeLabel ? ` (${evaluateeLabel})` : ""} — خودارزیابی اجباری ارسال نشد.`,
        detailLine:
          "اهداف قفل و توافق سه‌طرفه تکمیل شده بود؛ ارزیابی‌شونده باید تا پایان مهلت مرحله آغاز فرم خودارزیابی را در چت تکمیل و ارسال می‌کرد.",
      };
    }
    return {
      responsiblePartyLine:
        "توافق اهداف تا پایان مهلت مرحله آغاز به‌طور کامل نهایی نشد.",
      detailLine: "تأییدها ثبت شده بود اما شرایط خروج از مرحله اولیه تکمیل نشد.",
    };
  }

  if (closeReason === "PHASE_TASKS_INCOMPLETE") {
    const phase = assignment?.currentPhase ?? "FINAL";
    return {
      responsiblePartyLine: `مسئول تکمیل‌نشدن کارهای مرحله ${phase}: ${roleFa("EVALUATOR")}${evaluatorLabel ? ` (${evaluatorLabel})` : ""} — فرم نهایی ارزیابی ارسال نشد.`,
      detailLine:
        "در این روش ارزیابی، ارسال فرم نهایی در مرحله پایان دوره بر عهدهٔ ارزیاب است.",
    };
  }

  return {
    responsiblePartyLine: "علت بسته‌شدن در سامانه ثبت شده است.",
    detailLine: null,
  };
};

export const loadParticipantLabels = async (tx, companyId, assignment) => {
  const ids = [
    assignment?.evaluateeEmployeeId,
    assignment?.evaluatorEmployeeId,
  ].filter(Boolean);
  if (!ids.length) {
    return { evaluateeLabel: null, evaluatorLabel: null };
  }
  const rows = await tx.employee.findMany({
    where: { companyId, id: { in: ids } },
    select: {
      id: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });
  const byId = new Map(rows.map((row) => [row.id, formatEmployeeDisplayName(row)]));
  return {
    evaluateeLabel: byId.get(assignment.evaluateeEmployeeId) ?? null,
    evaluatorLabel: byId.get(assignment.evaluatorEmployeeId) ?? null,
  };
};