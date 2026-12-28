import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { assertValidIntervalBounds } from "../shared/date-interval.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";
import { recordOrgStructureVersionStatusChange } from "./org-structure-version-status-history.js";

/**
 * validTo روی OrgStructureVersion = پایان بازه اعتبار **رسمی/تجاری** مصوبه (نه تاریخ بازه structural).
 * سیاست interval همان date-interval: validFrom شامل، validTo غیرشامل.
 * هنگام supersede، validTo = validFrom نسخه جایگزین (پایان رسمی نسخه قبلی از آن تاریخ).
 */

const versionMetaSelect = {
  id: true,
  companyId: true,
  versionNumber: true,
  title: true,
  status: true,
  validFrom: true,
  validTo: true,
};

const assertSupersedeInterval = (row, validToDate) => {
  if (!row.validFrom) {
    return;
  }
  try {
    assertValidIntervalBounds({ validFrom: row.validFrom, validTo: validToDate });
  } catch {
    throw createError(
      "تاریخ اثر نسخه جدید قبل از تاریخ اثر نسخه رسمی قبلی است؛ انتشار ممکن نیست",
      409,
      "ORG_STRUCTURE_VERSION_SUPERSEDE_VALIDITY_CONFLICT",
      {
        previousVersionId: row.id,
        previousValidFrom: toDateOnly(row.validFrom),
        newValidFrom: toDateOnly(validToDate),
      },
    );
  }
};

const supersedeOnePublishedVersion = async (
  tx,
  {
    companyId,
    row,
    validToDate,
    supersededByVersionId,
    actorUserId,
  },
) => {
  if (row.status !== "PUBLISHED") {
    return null;
  }
  assertSupersedeInterval(row, validToDate);

  const updated = await tx.orgStructureVersion.update({
    where: { id: row.id },
    data: {
      status: "SUPERSEDED",
      validTo: validToDate,
    },
    select: versionMetaSelect,
  });

  await recordOrgStructureVersionStatusChange(tx, {
    companyId,
    versionId: row.id,
    fromStatus: "PUBLISHED",
    toStatus: "SUPERSEDED",
    changedById: actorUserId,
    note: "جایگزینی با انتشار نسخه رسمی جدید",
    metadata: {
      supersededByVersionId,
      validTo: toDateOnly(validToDate),
      validToPolicy: "EXCLUSIVE_END_AT_REPLACEMENT_VALID_FROM",
    },
  });

  await auditOrgStructureLifecycle(tx, {
    companyId,
    userId: actorUserId,
    action: "ORG_STRUCTURE_VERSION_SUPERSEDED",
    entityType: "ORG_STRUCTURE_VERSION",
    entityId: row.id,
    oldValues: { status: "PUBLISHED", validTo: row.validTo ? toDateOnly(row.validTo) : null },
    newValues: {
      status: "SUPERSEDED",
      validTo: toDateOnly(validToDate),
      supersededByVersionId,
    },
  });

  return updated;
};

/**
 * همه نسخه‌های PUBLISHED قبلی شرکت (به‌جز نسخه در حال انتشار) را SUPERSEDED می‌کند.
 * operationalOrgStructureVersionId دست‌نخورده می‌ماند.
 */
export const supersedePriorPublishedOrgStructureVersions = async (
  tx,
  {
    companyId,
    publishingVersionId,
    supersededByValidFrom,
    actorUserId,
  },
) => {
  const validToDate = parseDate(supersededByValidFrom);
  const rows = await tx.orgStructureVersion.findMany({
    where: {
      companyId,
      status: "PUBLISHED",
      id: { not: publishingVersionId },
    },
    select: versionMetaSelect,
    orderBy: { versionNumber: "asc" },
  });

  const superseded = [];
  for (const row of rows) {
    const updated = await supersedeOnePublishedVersion(tx, {
      companyId,
      row,
      validToDate,
      supersededByVersionId: publishingVersionId,
      actorUserId,
    });
    if (updated) {
      superseded.push({
        id: updated.id,
        versionNumber: updated.versionNumber,
        validTo: toDateOnly(updated.validTo),
      });
    }
  }
  return superseded;
};