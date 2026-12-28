import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { assertOrgStructureVersionRead } from "./org-structure-version.authorization.js";
import { loadOrgStructureVersionSnapshotContent } from "./org-structure-version.service.js";
import { assertOrgStructureVersionDraftEditable } from "./org-structure-version-lock.util.js";
import { createError } from "../../errors/error.js";
import { runOrgStructurePublishPreflight } from "./org-structure-version-publish-preflight.service.js";
import {
  PREFLIGHT_PHASE,
  buildPreflightDatePolicyNotes,
  resolveVersionPreflightStructuralDate,
} from "./org-structure-version-preflight-effective-dates.js";
import { isDecreeValidFromInFuture } from "./org-structure-version-decree-valid-from.js";

/**
 * در پیش‌پرواز عملیاتی/انتشار، این دسته‌ها critical هستند؛ در اعتبارسنجی Draft به WARNING تبدیل می‌شوند.
 */
const LIVE_DEPENDENCY_CRITICAL_KINDS = new Set([
  "POSITION_ASSIGNMENT_NOT_IN_SNAPSHOT",
  "POSITION_ASSIGNMENT_ON_INACTIVE_SNAPSHOT",
  "POSITION_NOT_ACTIVE_IN_SNAPSHOT",
  "JOB_ASSIGNMENT_NOT_IN_SNAPSHOT",
  "JOB_ASSIGNMENT_ON_INACTIVE_SNAPSHOT",
  "JOB_NOT_ACTIVE_IN_SNAPSHOT",
  "POSITION_CAPACITY_EXCEEDED",
]);

const downgradeLiveDependencyIssues = (critical, warnings) => {
  const draftCritical = [];
  const draftWarnings = [...warnings];

  for (const item of critical) {
    if (LIVE_DEPENDENCY_CRITICAL_KINDS.has(item.kind)) {
      draftWarnings.push({
        ...item,
        severity: "warning",
        draftNote:
          "این مورد در طراحی Draft مجاز است؛ عملیاتی‌سازی تا رفع ناسازگاری با انتساب‌های Live مسدود می‌شود.",
      });
      continue;
    }
    draftCritical.push(item);
  }

  return { draftCritical, draftWarnings };
};

/**
 * اعتبارسنجی طراحی مستقل نسخه (فقط PROPOSED).
 * سازگاری ساختاری → blocking؛ وابستگی‌های Live → warning؛ وضعیت عملیاتی‌سازی در activationReadiness.
 */
export const runOrgStructureVersionDraftValidation = async (
  prisma,
  { companyId, versionId, effectiveFrom = null },
) => {
  const version = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: {
      id: true,
      status: true,
      title: true,
      versionNumber: true,
      validFrom: true,
      captureAsOfDate: true,
    },
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }
  assertOrgStructureVersionDraftEditable(version.status);

  const draftStructural = resolveVersionPreflightStructuralDate(version, {
    phase: PREFLIGHT_PHASE.DRAFT,
    queryEffectiveFrom: effectiveFrom,
  });
  const activationStructural = resolveVersionPreflightStructuralDate(version, {
    phase: PREFLIGHT_PHASE.ACTIVATE,
  });

  const content = await loadOrgStructureVersionSnapshotContent(prisma, {
    companyId,
    versionId,
  });

  const draftPreflight = await runOrgStructurePublishPreflight(prisma, {
    companyId,
    versionId,
    effectiveFrom: draftStructural.date,
    content,
  });

  const activationPreflight = await runOrgStructurePublishPreflight(prisma, {
    companyId,
    versionId,
    effectiveFrom: activationStructural.date,
    content,
  });

  const { draftCritical, draftWarnings } = downgradeLiveDependencyIssues(
    draftPreflight.critical,
    draftPreflight.warnings,
  );

  if (version.validFrom && isDecreeValidFromInFuture(version.validFrom)) {
    draftCritical.push({
      kind: "DECREE_VALID_FROM_IN_FUTURE",
      severity: "critical",
      message:
        "تاریخ اثر مصوبه نمی‌تواند بعد از امروز باشد (Policy A). تصویب/انتشار با این تاریخ مسدود است.",
    });
  }
  if (effectiveFrom && isDecreeValidFromInFuture(effectiveFrom)) {
    draftCritical.push({
      kind: "DRAFT_QUERY_EFFECTIVE_FROM_IN_FUTURE",
      severity: "critical",
      message:
        "تاریخ مرجع اعتبارسنجی پیش‌نویس (?effectiveFrom) نمی‌تواند بعد از امروز باشد.",
    });
  }

  const versionValidFromIso = version.validFrom ? toDateOnly(version.validFrom) : null;
  const effectiveDatePolicy = buildPreflightDatePolicyNotes({
    draftStructural,
    activationStructural,
    versionValidFromIso,
  });

  const extraWarnings = [...draftWarnings];
  if (
    draftStructural.isFutureValidFrom &&
    draftStructural.source === "CAPTURE_AS_OF_DATE"
  ) {
    extraWarnings.push({
      kind: "DRAFT_FUTURE_CAPTURE_REFERENCE_DATE",
      severity: "warning",
      message:
        "تاریخ Capture بعد از امروز است؛ پیش‌نمایش روابط فعال ممکن است با روز عملیاتی‌سازی متفاوت باشد.",
      structuralEffectiveFrom: draftStructural.dateIso,
      dateSource: draftStructural.source,
    });
  }

  return {
    version: {
      id: version.id,
      versionNumber: version.versionNumber,
      title: version.title,
      status: version.status,
      validFrom: versionValidFromIso,
    },
    validationPhase: "DRAFT",
    structuralEffectiveFrom: draftStructural.dateIso,
    structuralEffectiveFromSource: draftStructural.source,
    effectiveDatePolicy,
    reportingRelationsPolicy:
      "روابط گزارش‌دهی (REPORTING) و سرپرستی در Snapshot نسخه پشتیبانی نمی‌شوند؛ فقط MANAGERIAL اصلی (isPrimary).",
    critical: draftCritical,
    warnings: extraWarnings,
    hasDraftBlockingIssues: draftCritical.length > 0,
    activationReadiness: {
      wouldBlockActivation: activationPreflight.hasBlockingConflicts,
      activationCriticalCount: activationPreflight.critical.length,
      activationWarningCount: activationPreflight.warnings.length,
      activationStructuralEffectiveFrom: activationStructural.dateIso,
      activationStructuralEffectiveFromSource: activationStructural.source,
    },
    snapshotSummary: draftPreflight.snapshotSummary,
  };
};

export const getOrgStructureVersionDraftValidation = async (
  prisma,
  { companyId, versionId, actorUserId, effectiveFrom = null },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);
  return runOrgStructureVersionDraftValidation(prisma, {
    companyId,
    versionId,
    effectiveFrom,
  });
};