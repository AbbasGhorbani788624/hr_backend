import { createError } from "../../errors/error.js";
import { assertOrgStructureVersionActivate } from "./org-structure-version.authorization.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { loadOrgStructureVersionSnapshotContent } from "./org-structure-version.service.js";
import { applyOrgStructureSnapshotToLive } from "./org-structure-version-apply-snapshot.service.js";
import { applySnapshotAssignmentsToLive } from "./org-structure-version-apply-assignments.service.js";
import { enrichSnapshotContentPositionJobLinks } from "./derive-snapshot-position-job-links.js";
import {
  assertPublishPreflightAllowsPublish,
  runOrgStructurePublishPreflight,
} from "./org-structure-version-publish-preflight.service.js";
import { withOrgStructureActivationLock } from "./org-structure-version-activation-lock.service.js";
import {
  OPERATION_TYPES,
  recordOperationalActivationHistory,
  resolveOperationalActivationType,
} from "./org-structure-operational-activation-history.service.js";
import { assertDecreeValidFromNotFuture } from "./org-structure-version-decree-valid-from.js";

const versionActivateSelect = {
  id: true,
  companyId: true,
  versionNumber: true,
  title: true,
  status: true,
  validFrom: true,
  validTo: true,
  publishedAt: true,
  operationalAppliedAt: true,
};

const ACTIVATABLE_STATUSES = new Set(["PUBLISHED", "SUPERSEDED"]);

/**
 * خطای برگشتی از callback داخل activation lock را به API می‌رساند.
 * خطاهای اپلیکیشن (دارای statusCode + code) بدون بازپیچیدن حفظ می‌شوند.
 */
export const rethrowOrgStructureActivationLockError = (error) => {
  if (
    error instanceof Error &&
    typeof error.statusCode === "number" &&
    error.statusCode >= 400 &&
    error.statusCode <= 599 &&
    typeof error.code === "string" &&
    error.code.length > 0
  ) {
    throw error;
  }
  throw createError(
    error instanceof Error ? error.message : "عملیاتی‌سازی ناموفق بود",
    500,
    "ORG_STRUCTURE_ACTIVATION_FAILED",
  );
};

export const activateOrgStructureVersionInTx = async (
  tx,
  {
    companyId,
    versionId,
    actorUserId,
    activationSource = "API",
    forceReapply = false,
  },
) => {
  const version = await tx.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: versionActivateSelect,
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }
  if (!ACTIVATABLE_STATUSES.has(version.status)) {
    throw createError(
      "فقط نسخه منتشرشده یا جایگزین‌شده قابل عملیاتی‌سازی است",
      409,
      "ORG_STRUCTURE_VERSION_INVALID_STATUS_FOR_ACTIVATION",
      { status: version.status },
    );
  }

  if (version.validFrom) {
    assertDecreeValidFromNotFuture(version.validFrom);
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

  const structuralEffectiveFrom = parseDate(calendarTodayIso());
  const previousOperationalId = company.operationalOrgStructureVersionId;

  if (previousOperationalId === versionId && !forceReapply) {
    return {
      skipped: true,
      reason: "ALREADY_OPERATIONAL_VERSION",
      versionId,
      isOperationalForCompany: true,
      structuralEffectiveFrom: toDateOnly(structuralEffectiveFrom),
      message:
        "این نسخه هم‌اکنون نسخه عملیاتی شرکت است. برای بازاعمال Snapshot از عملیات بازاعمال استفاده کنید.",
    };
  }

  const snapshotContentRaw = await loadOrgStructureVersionSnapshotContent(tx, {
    companyId,
    versionId,
  });
  const snapshotContent = enrichSnapshotContentPositionJobLinks(snapshotContentRaw, {
    asOfDate: structuralEffectiveFrom,
  });

  const preflight = await runOrgStructurePublishPreflight(tx, {
    companyId,
    versionId,
    effectiveFrom: structuralEffectiveFrom,
    content: snapshotContentRaw,
  });
  assertPublishPreflightAllowsPublish(preflight);

  let previousVersionNumber = null;
  if (previousOperationalId && previousOperationalId !== versionId) {
    const prev = await tx.orgStructureVersion.findFirst({
      where: { id: previousOperationalId, companyId },
      select: { versionNumber: true },
    });
    previousVersionNumber = prev?.versionNumber ?? null;
  }

  const operationType =
    forceReapply && previousOperationalId === versionId
      ? OPERATION_TYPES.REAPPLY
      : resolveOperationalActivationType({
          previousOperationalVersionId: previousOperationalId,
          previousVersionNumber,
          newVersionNumber: version.versionNumber,
        });

  const applyResult = await applyOrgStructureSnapshotToLive(tx, {
    companyId,
    content: snapshotContent,
    effectiveFrom: structuralEffectiveFrom,
    actorUserId,
  });

  const assignmentApplyResult = await applySnapshotAssignmentsToLive(tx, {
    companyId,
    content: snapshotContent,
    effectiveFrom: structuralEffectiveFrom,
    actorUserId,
  });

  const appliedAt = new Date();
  await tx.orgStructureVersion.update({
    where: { id: versionId },
    data: { operationalAppliedAt: appliedAt },
  });

  await tx.company.update({
    where: { id: companyId },
    data: { operationalOrgStructureVersionId: versionId },
  });

  await recordOperationalActivationHistory(tx, {
    companyId,
    activatedVersionId: versionId,
    activatedVersionStatus: version.status,
    actorUserId,
    previousOperationalVersionId: previousOperationalId,
    operationType,
    structuralEffectiveFrom,
    applyResult: { structure: applyResult, assignments: assignmentApplyResult },
    applyPlan: preflight.applyPlan,
    preflightWarnings: preflight.warnings,
    activationSource,
    skippedApply: false,
  });

  return {
    skipped: false,
    versionId,
    operationType,
    structuralEffectiveFrom: toDateOnly(structuralEffectiveFrom),
    versionValidFrom: version.validFrom ? toDateOnly(version.validFrom) : null,
    operationalAppliedAt: appliedAt.toISOString(),
    isOperationalForCompany: true,
    applyResult: { structure: applyResult, assignments: assignmentApplyResult },
    preflightWarnings: preflight.warnings,
    applyPlan: preflight.applyPlan,
    previousOperationalVersionId: previousOperationalId,
  };
};

export const activateOrgStructureVersionOperational = async (
  prisma,
  params,
) => {
  const { companyId, actorUserId } = params;
  await assertOrgStructureVersionActivate(prisma, actorUserId, companyId);
  const lockOutcome = await withOrgStructureActivationLock(companyId, async () =>
    prisma.$transaction(async (tx) => activateOrgStructureVersionInTx(tx, params), {
      isolationLevel: "Serializable",
    }),
  );

  if (lockOutcome.status === "skipped") {
    throw createError(
      "عملیاتی‌سازی دیگری برای این شرکت در حال اجراست؛ لطفاً چند لحظه بعد دوباره تلاش کنید",
      409,
      "ORG_STRUCTURE_ACTIVATION_LOCK_HELD",
    );
  }
  if (lockOutcome.status === "failed") {
    rethrowOrgStructureActivationLockError(lockOutcome.error);
  }
  return lockOutcome.result;
};

export const reapplyOrgStructureVersionOperational = async (prisma, params) =>
  activateOrgStructureVersionOperational(prisma, {
    ...params,
    forceReapply: true,
    activationSource: params.activationSource ?? "API_REAPPLY",
  });