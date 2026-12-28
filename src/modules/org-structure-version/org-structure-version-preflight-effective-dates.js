import { createError } from "../../errors/error.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

export const PREFLIGHT_PHASE = {
  DRAFT: "DRAFT",
  PUBLISH: "PUBLISH",
  ACTIVATE: "ACTIVATE",
};

/**
 * @typedef {{ date: Date, dateIso: string, source: string, isFutureValidFrom?: boolean }} ResolvedPreflightDate
 */

const operationalReadinessToday = (todayIso) => ({
  date: parseDate(todayIso),
  dateIso: todayIso,
  source: "OPERATIONAL_READINESS_CALENDAR_TODAY",
});

/**
 * تاریخ مرجع برای preflight ساختاری (روابط فعال، برنامه اعمال، …).
 *
 * Policy A:
 * - PUBLISH / ACTIVATE → روز جاری تقویم (همان تاریخ Apply عملیاتی)
 * - validFrom مصوبه فقط متادیتای decree است و هرگز به apply Live پاس داده نمی‌شود
 * - DRAFT → queryEffectiveFrom | validFrom | captureAsOfDate (هرگز پیش‌فرض خاموش به «امروز»)
 */
export const resolveVersionPreflightStructuralDate = (
  version,
  { phase, queryEffectiveFrom = null },
) => {
  const todayIso = calendarTodayIso();

  if (phase === PREFLIGHT_PHASE.ACTIVATE) {
    return {
      ...operationalReadinessToday(todayIso),
      source: "ACTIVATION_CALENDAR_TODAY",
    };
  }

  if (phase === PREFLIGHT_PHASE.PUBLISH) {
    if (!version?.validFrom) {
      throw createError(
        "نسخه بدون تاریخ اثرگذاری برای پیش‌پرواز انتشار قابل ارزیابی نیست",
        409,
        "ORG_STRUCTURE_VERSION_MISSING_VALID_FROM",
      );
    }
    return {
      ...operationalReadinessToday(todayIso),
      source: "PUBLISH_OPERATIONAL_READINESS_CALENDAR_TODAY",
      decreeValidFromIso: toDateOnly(version.validFrom),
    };
  }

  if (queryEffectiveFrom) {
    const dateIso = toDateOnly(parseDate(queryEffectiveFrom));
    return {
      date: parseDate(queryEffectiveFrom),
      dateIso,
      source: "QUERY_EFFECTIVE_FROM",
      isFutureValidFrom: dateIso > todayIso,
    };
  }

  if (version?.validFrom) {
    const dateIso = toDateOnly(version.validFrom);
    return {
      date: parseDate(version.validFrom),
      dateIso,
      source: "VERSION_VALID_FROM",
      isFutureValidFrom: dateIso > todayIso,
    };
  }

  if (!version?.captureAsOfDate) {
    throw createError(
      "تاریخ Capture نسخه برای ارزیابی پیش‌نویس موجود نیست",
      500,
      "ORG_STRUCTURE_VERSION_MISSING_CAPTURE_DATE",
    );
  }

  const dateIso = toDateOnly(version.captureAsOfDate);
  return {
    date: parseDate(version.captureAsOfDate),
    dateIso,
    source: "CAPTURE_AS_OF_DATE",
    isFutureValidFrom: dateIso > todayIso,
  };
};

export const buildPreflightDatePolicyNotes = ({
  draftStructural,
  activationStructural,
  versionValidFromIso = null,
}) => ({
  draftStructuralCheck: {
    applyEffectiveAsOf: draftStructural.dateIso,
    dateSource: draftStructural.source,
    isFutureReferenceDate: Boolean(draftStructural.isFutureValidFrom),
  },
  activationReadinessCheck: {
    applyEffectiveAsOf: activationStructural.dateIso,
    dateSource: activationStructural.source,
    note: "پیش‌بینی مسدود بودن عملیاتی‌سازی بر اساس روز جاری (همان منطق activate-preflight).",
  },
  decreeValidFrom:
    versionValidFromIso != null
      ? {
          dateIso: versionValidFromIso,
          role: "DECREE_METADATA_ONLY",
          note: "تاریخ مصوبه/نسخه؛ اعمال بازه‌های ساختاری عملیاتی فقط در روز موفقیت عملیاتی‌سازی.",
        }
      : null,
  publishPreflightUses:
    "همان روز جاری تقویم که عملیاتی‌سازی برای پیش‌پرواز و Apply استفاده می‌کند (Policy A).",
  activateApplyUses:
    "تاریخ جاری روز فعال‌سازی — مستقل از تاریخ مصوبه.",
  versionValidFrom: versionValidFromIso,
  futureValidFromNote: null,
});