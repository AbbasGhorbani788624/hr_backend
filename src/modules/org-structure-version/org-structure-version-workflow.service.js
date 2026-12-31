import { createError } from "../../errors/error.js";
import { assertValidIntervalBounds } from "../shared/date-interval.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";
import {
  assertOrgStructureVersionApprove,
  assertOrgStructureVersionPublish,
  assertOrgStructureVersionRead,
} from "./org-structure-version.authorization.js";
import {
  assertOrgStructureVersionNotLocked,
  isOrgStructureVersionLocked,
} from "./org-structure-version-lock.util.js";
import {
  recordOrgStructureVersionStatusChange,
  listOrgStructureVersionStatusHistory,
} from "./org-structure-version-status-history.js";
import {
  assertPublishPreflightAllowsPublish,
  runPublishPreflightForOrgStructureVersion,
} from "./org-structure-version-publish-preflight.service.js";
import { supersedePriorPublishedOrgStructureVersions } from "./org-structure-version-supersede.service.js";
import { assertDecreeValidFromNotFuture } from "./org-structure-version-decree-valid-from.js";

const versionWorkflowSelect = {
  id: true,
  companyId: true,
  versionNumber: true,
  title: true,
  status: true,
  captureAsOfDate: true,
  validFrom: true,
  validTo: true,
  resolutionReference: true,
  approvalNote: true,
  approvedAt: true,
  approvedById: true,
  publishedAt: true,
  operationalAppliedAt: true,
  createdById: true,
};

const formatWorkflowVersion = (row) => ({
  ...row,
  validFrom: row.validFrom ? toDateOnly(row.validFrom) : null,
  validTo: row.validTo ? toDateOnly(row.validTo) : null,
  approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
  publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
  operationalAppliedAt: row.operationalAppliedAt
    ? row.operationalAppliedAt.toISOString()
    : null,
});

export const getOrgStructureVersionStatusHistory = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);

  const exists = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: { id: true },
  });
  if (!exists) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  return listOrgStructureVersionStatusHistory(prisma, { companyId, versionId });
};

export const approveOrgStructureVersion = async (
  prisma,
  {
    companyId,
    versionId,
    actorUserId,
    effectiveFrom,
    resolutionReference = undefined,
    approvalNote = null,
  },
) => {
  await assertOrgStructureVersionApprove(prisma, actorUserId, companyId);

  if (!effectiveFrom) {
    throw createError(
      "تاریخ اثرگذاری (effectiveFrom) برای تصویب الزامی است",
      400,
      "ORG_STRUCTURE_VERSION_EFFECTIVE_FROM_REQUIRED",
    );
  }

  const effectiveFromDate = parseDate(effectiveFrom);
  assertValidIntervalBounds({ validFrom: effectiveFromDate, validTo: null });
  assertDecreeValidFromNotFuture(effectiveFromDate);

  return prisma.$transaction(async (tx) => {
    const current = await tx.orgStructureVersion.findFirst({
      where: { id: versionId, companyId },
      select: versionWorkflowSelect,
    });
    if (!current) {
      throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
    }
    assertOrgStructureVersionNotLocked(current, "تصویب مجدد");

    if (current.status !== "PROPOSED") {
      throw createError(
        "فقط نسخه‌های پیشنهادی (PROPOSED) قابل تصویب هستند",
        409,
        "ORG_STRUCTURE_VERSION_INVALID_STATUS_FOR_APPROVE",
        { status: current.status },
      );
    }

    const data = {
      status: "APPROVED",
      approvedAt: new Date(),
      approvedById: actorUserId,
      validFrom: effectiveFromDate,
      approvalNote,
    };
    if (resolutionReference !== undefined) {
      data.resolutionReference = resolutionReference;
    }

    const updated = await tx.orgStructureVersion.update({
      where: { id: versionId },
      data,
      select: versionWorkflowSelect,
    });

    await recordOrgStructureVersionStatusChange(tx, {
      companyId,
      versionId,
      fromStatus: "PROPOSED",
      toStatus: "APPROVED",
      changedById: actorUserId,
      note: approvalNote,
      metadata: {
        effectiveFrom: toDateOnly(effectiveFromDate),
        resolutionReference: data.resolutionReference ?? current.resolutionReference,
        approvedById: actorUserId,
        createdById: current.createdById,
      },
    });

    await auditOrgStructureLifecycle(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_APPROVED",
      entityType: "ORG_STRUCTURE_VERSION",
      entityId: versionId,
      oldValues: { status: "PROPOSED" },
      newValues: {
        status: "APPROVED",
        validFrom: toDateOnly(effectiveFromDate),
        resolutionReference: updated.resolutionReference,
      },
    });

    return formatWorkflowVersion(updated);
  });
};

export const publishOrgStructureVersion = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionPublish(prisma, actorUserId, companyId);

  return prisma.$transaction(
    async (tx) => {
      const version = await tx.orgStructureVersion.findFirst({
        where: { id: versionId, companyId },
        select: versionWorkflowSelect,
      });
      if (!version) {
        throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
      }

      const company = await tx.company.findFirst({
        where: { id: companyId },
        select: {
          id: true,
          operationalOrgStructureVersionId: true,
          publishedOrgStructureVersionId: true,
        },
      });
      if (!company) {
        throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
      }

      if (version.status === "PUBLISHED" || version.status === "SUPERSEDED") {
        if (version.status === "PUBLISHED") {
          return {
            ...formatWorkflowVersion(version),
            isLatestPublishedForCompany:
              company.publishedOrgStructureVersionId === versionId,
            isOperationalForCompany:
              company.operationalOrgStructureVersionId === versionId,
            publishSkipped: true,
            reason: "ALREADY_PUBLISHED",
          };
        }
        throw createError(
          "نسخه جایگزین‌شده را نمی‌توان دوباره منتشر کرد؛ برای بازگشت عملیاتی از عملیاتی‌سازی استفاده کنید",
          409,
          "ORG_STRUCTURE_VERSION_ALREADY_SUPERSEDED",
        );
      }

      if (version.status !== "APPROVED") {
        throw createError(
          "فقط نسخه‌های تصویب‌شده (APPROVED) قابل انتشار هستند",
          409,
          "ORG_STRUCTURE_VERSION_INVALID_STATUS_FOR_PUBLISH",
          { status: version.status },
        );
      }

      if (!version.validFrom) {
        throw createError(
          "نسخه بدون تاریخ اثرگذاری تصویب‌شده قابل انتشار نیست",
          409,
          "ORG_STRUCTURE_VERSION_MISSING_VALID_FROM",
        );
      }

      assertDecreeValidFromNotFuture(version.validFrom);

      const effectiveFromDate = parseDate(version.validFrom);
      const newValidFrom = toDateOnly(version.validFrom);
      const publishedAt = new Date();
      const previousOperationalId = company.operationalOrgStructureVersionId;

      const operationalPreflightDate = parseDate(calendarTodayIso());
      const preflight = await runPublishPreflightForOrgStructureVersion(tx, {
        companyId,
        versionId,
        effectiveFrom: operationalPreflightDate,
      });
      assertPublishPreflightAllowsPublish(preflight);

      const previousPublishedId = company.publishedOrgStructureVersionId;
      const supersededVersions = await supersedePriorPublishedOrgStructureVersions(tx, {
        companyId,
        publishingVersionId: versionId,
        supersededByValidFrom: effectiveFromDate,
        actorUserId,
      });

      const published = await tx.orgStructureVersion.update({
        where: { id: versionId },
        data: {
          status: "PUBLISHED",
          publishedAt,
        },
        select: versionWorkflowSelect,
      });

      await tx.company.update({
        where: { id: companyId },
        data: { publishedOrgStructureVersionId: versionId },
      });

      await recordOrgStructureVersionStatusChange(tx, {
        companyId,
        versionId,
        fromStatus: "APPROVED",
        toStatus: "PUBLISHED",
        changedById: actorUserId,
        metadata: {
          publishedAt: publishedAt.toISOString(),
          effectiveFrom: newValidFrom,
          previousOperationalVersionId: previousOperationalId,
          previousPublishedVersionId: previousPublishedId,
          supersededVersionIds: supersededVersions.map((row) => row.id),
          preflightPhase: "PUBLISH",
          applyEffectiveAsOf: preflight.applyEffectiveAsOf ?? newValidFrom,
          preflightWarnings: preflight.warnings ?? [],
          applyPlan: preflight.applyPlan ?? null,
          snapshotSummary: preflight.snapshotSummary ?? null,
        },
      });

      await auditOrgStructureLifecycle(tx, {
        companyId,
        userId: actorUserId,
        action: "ORG_STRUCTURE_VERSION_PUBLISHED",
        entityType: "ORG_STRUCTURE_VERSION",
        entityId: versionId,
        oldValues: { status: "APPROVED" },
        newValues: {
          status: "PUBLISHED",
          publishedAt: publishedAt.toISOString(),
          validFrom: newValidFrom,
        },
      });

      return {
        ...formatWorkflowVersion(published),
        isLatestPublishedForCompany: true,
        isOperationalForCompany:
          company.operationalOrgStructureVersionId === versionId,
        effectiveFrom: newValidFrom,
        previousOperationalVersionId: previousOperationalId,
        previousPublishedVersionId: previousPublishedId,
        supersededVersions,
        publishPreflight: {
          preflightPhase: "PUBLISH",
          applyEffectiveAsOf: preflight.applyEffectiveAsOf ?? newValidFrom,
          warnings: preflight.warnings ?? [],
          hasBlockingConflicts: false,
          applyPlan: preflight.applyPlan ?? null,
          snapshotSummary: preflight.snapshotSummary ?? null,
        },
      };
    },
    { isolationLevel: "Serializable" },
  );
};

/** رویداد ثابت در metadata تاریخچه — بازگرداندن نسخه تأییدشده برای اصلاح */
export const ORG_STRUCTURE_VERSION_RETURNED_FOR_CORRECTION_EVENT =
  "RETURNED_FOR_CORRECTION";

export const returnOrgStructureVersionForCorrection = async (
  prisma,
  { companyId, versionId, actorUserId, correctionReason },
) => {
  await assertOrgStructureVersionApprove(prisma, actorUserId, companyId);

  const reason = typeof correctionReason === "string" ? correctionReason.trim() : "";
  if (!reason) {
    throw createError(
      "دلیل بازگرداندن برای اصلاح الزامی است",
      400,
      "ORG_STRUCTURE_VERSION_CORRECTION_REASON_REQUIRED",
    );
  }
  if (reason.length > 5000) {
    throw createError(
      "دلیل بازگرداندن بیش از حد مجاز است",
      400,
      "ORG_STRUCTURE_VERSION_CORRECTION_REASON_TOO_LONG",
    );
  }

  return prisma.$transaction(async (tx) => {
    const current = await tx.orgStructureVersion.findFirst({
      where: { id: versionId, companyId },
      select: versionWorkflowSelect,
    });
    if (!current) {
      throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
    }

    if (current.status === "ARCHIVED") {
      throw createError(
        "نسخه بایگانی‌شده قابل بازگرداندن برای اصلاح نیست",
        409,
        "ORG_STRUCTURE_VERSION_ARCHIVED",
      );
    }

    assertOrgStructureVersionNotLocked(current, "بازگرداندن برای اصلاح");

    if (current.status === "PROPOSED") {
      throw createError(
        "این نسخه هم‌اکنون پیشنهادی است و قابل ویرایش است",
        409,
        "ORG_STRUCTURE_VERSION_ALREADY_EDITABLE",
      );
    }

    if (current.status !== "APPROVED") {
      throw createError(
        "فقط نسخه‌های تأییدشده و منتشرنشده قابل بازگرداندن برای اصلاح هستند",
        409,
        "ORG_STRUCTURE_VERSION_INVALID_STATUS_FOR_CORRECTION",
        { status: current.status },
      );
    }

    if (current.publishedAt) {
      throw createError(
        "نسخه منتشرشده قابل بازگرداندن برای اصلاح نیست",
        409,
        "ORG_STRUCTURE_VERSION_ALREADY_PUBLISHED",
      );
    }

    const previousApproval = {
      approvedAt: current.approvedAt ? current.approvedAt.toISOString() : null,
      approvedById: current.approvedById,
      validFrom: current.validFrom ? toDateOnly(current.validFrom) : null,
      resolutionReference: current.resolutionReference,
      approvalNote: current.approvalNote,
    };

    const updated = await tx.orgStructureVersion.update({
      where: { id: versionId },
      data: {
        status: "PROPOSED",
        approvedAt: null,
        approvedById: null,
        validFrom: null,
        approvalNote: null,
      },
      select: versionWorkflowSelect,
    });

    await recordOrgStructureVersionStatusChange(tx, {
      companyId,
      versionId,
      fromStatus: "APPROVED",
      toStatus: "PROPOSED",
      changedById: actorUserId,
      note: reason,
      metadata: {
        eventType: ORG_STRUCTURE_VERSION_RETURNED_FOR_CORRECTION_EVENT,
        correctionReason: reason,
        correctionRequestedById: actorUserId,
        correctionRequestedAt: new Date().toISOString(),
        invalidatedApproval: previousApproval,
      },
    });

    await auditOrgStructureLifecycle(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_RETURNED_FOR_CORRECTION",
      entityType: "ORG_STRUCTURE_VERSION",
      entityId: versionId,
      oldValues: {
        status: "APPROVED",
        ...previousApproval,
      },
      newValues: {
        status: "PROPOSED",
        correctionReason: reason,
      },
    });

    return formatWorkflowVersion(updated);
  });
};

export const assertOrgStructureVersionDeletable = (version) => {
  assertOrgStructureVersionNotLocked(version, "حذف");
};

export { isOrgStructureVersionLocked };