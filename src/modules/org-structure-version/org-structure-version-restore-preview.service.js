import { createError } from "../../errors/error.js";
import { assertOrgStructureVersionRead } from "./org-structure-version.authorization.js";
import { getOrgStructureVersionContent } from "./org-structure-version.service.js";
import { runOrgStructureRestorePreflight } from "./org-structure-version-restore-conflicts.service.js";

export const getOrgStructureVersionRestorePreview = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);

  const version = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: {
      id: true,
      versionNumber: true,
      title: true,
      status: true,
      captureAsOfDate: true,
    },
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  const content = await getOrgStructureVersionContent(prisma, {
    companyId,
    versionId,
    actorUserId,
  });

  const preflight = await runOrgStructureRestorePreflight(prisma, {
    companyId,
    content,
  });

  return {
    baseVersion: {
      id: version.id,
      versionNumber: version.versionNumber,
      title: version.title,
      status: version.status,
    },
    snapshotSummary: preflight.snapshotSummary,
    effectiveAsOf: preflight.effectiveAsOf,
    conflicts: preflight.conflicts,
    blocking: preflight.blocking,
    warnings: preflight.warnings,
    information: preflight.information,
    assignmentConflicts: preflight.assignmentConflicts,
    structuralBlocking: preflight.structuralBlocking,
    hasBlockingConflicts: preflight.hasBlockingConflicts,
    hasWarnings: preflight.hasWarnings,
    canCreateProposedVersion: preflight.canCreateProposedVersion,
    /** @deprecated از hasBlockingConflicts استفاده کنید */
    hasConflicts: preflight.hasBlockingConflicts || preflight.hasWarnings,
    note:
      "بازیابی فقط یک نسخهٔ ساختاری جدید (پیشنهادی) می‌سازد. ساختار عملیاتی، انتساب‌های کارکنان و ارزیابی‌ها تا زمان تصویب، انتشار و عملیاتی‌سازی جداگانه بدون تغییر می‌مانند.",
  };
};