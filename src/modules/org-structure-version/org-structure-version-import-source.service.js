import { createError } from "../../errors/error.js";
import { calendarTodayIso } from "../../utils/dates.js";
import { assertOrgStructureVersionCreate } from "./org-structure-version.authorization.js";
import { captureLiveOrgStructureSnapshot } from "./live-structure-snapshot.capture.js";
import { loadOrgStructureVersionSnapshotContent } from "./org-structure-version.service.js";
import { IMPORT_SOURCE_KIND, assertImportSourceParams } from "./org-structure-version-import.util.js";

export const listOrgStructureImportSources = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionCreate(prisma, actorUserId, companyId);

  const target = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: { id: true, status: true, title: true, versionNumber: true },
  });
  if (!target) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  const versions = await prisma.orgStructureVersion.findMany({
    where: {
      companyId,
      id: { not: versionId },
      status: { in: ["PROPOSED", "APPROVED", "PUBLISHED", "SUPERSEDED", "ARCHIVED"] },
    },
    orderBy: { versionNumber: "desc" },
    select: {
      id: true,
      versionNumber: true,
      title: true,
      status: true,
      captureAsOfDate: true,
      source: true,
    },
  });

  return {
    targetVersion: {
      id: target.id,
      title: target.title,
      versionNumber: target.versionNumber,
      status: target.status,
    },
    live: {
      available: true,
      suggestedCaptureAsOfDate: calendarTodayIso(),
    },
    versions: versions.map((row) => ({
      id: row.id,
      versionNumber: row.versionNumber,
      title: row.title,
      status: row.status,
      captureAsOfDate:
        row.captureAsOfDate instanceof Date
          ? row.captureAsOfDate.toISOString().slice(0, 10)
          : row.captureAsOfDate,
      source: row.source,
    })),
  };
};

export const loadImportSourceContent = async (
  prisma,
  { companyId, source, sourceVersionId, captureAsOfDate },
) => {
  assertImportSourceParams({ source, sourceVersionId });

  if (source === IMPORT_SOURCE_KIND.LIVE) {
    const payload = await captureLiveOrgStructureSnapshot(prisma, {
      companyId,
      asOfDate: captureAsOfDate ?? calendarTodayIso(),
    });
    return {
      sourceKind: IMPORT_SOURCE_KIND.LIVE,
      sourceVersionId: null,
      captureAsOfDate: payload.captureAsOfDate,
      content: payload,
    };
  }

  const sourceVersion = await prisma.orgStructureVersion.findFirst({
    where: { id: sourceVersionId, companyId },
    select: { id: true, status: true, title: true, versionNumber: true },
  });
  if (!sourceVersion) {
    throw createError("نسخه مبنا برای Import پیدا نشد", 404, "IMPORT_SOURCE_VERSION_NOT_FOUND");
  }

  const content = await loadOrgStructureVersionSnapshotContent(prisma, {
    companyId,
    versionId: sourceVersionId,
  });

  return {
    sourceKind: IMPORT_SOURCE_KIND.VERSION,
    sourceVersionId,
    sourceVersion,
    captureAsOfDate: content.captureAsOfDate,
    content,
  };
};