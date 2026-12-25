import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";
import { recordOrgStructureVersionStatusChange } from "./org-structure-version-status-history.js";

export const OPERATIONAL_ACTIVATION_KIND = "OPERATIONAL_ACTIVATION";

export const OPERATION_TYPES = {
  INITIAL: "INITIAL",
  SWITCH: "SWITCH",
  ROLLBACK: "ROLLBACK",
  REAPPLY: "REAPPLY",
};

export const resolveOperationalActivationType = ({
  previousOperationalVersionId,
  previousVersionNumber,
  newVersionNumber,
}) => {
  if (!previousOperationalVersionId) {
    return OPERATION_TYPES.INITIAL;
  }
  if (
    previousVersionNumber != null &&
    newVersionNumber != null &&
    newVersionNumber < previousVersionNumber
  ) {
    return OPERATION_TYPES.ROLLBACK;
  }
  return OPERATION_TYPES.SWITCH;
};

export const recordOperationalActivationHistory = async (
  tx,
  {
    companyId,
    activatedVersionId,
    activatedVersionStatus,
    actorUserId,
    previousOperationalVersionId,
    operationType,
    structuralEffectiveFrom,
    applyResult,
    applyPlan,
    preflightWarnings,
    activationSource,
    skippedApply = false,
  },
) => {
  const executedAt = new Date();
  const payload = {
    kind: OPERATIONAL_ACTIVATION_KIND,
    previousOperationalVersionId: previousOperationalVersionId ?? null,
    newOperationalVersionId: activatedVersionId,
    operationType,
    structuralEffectiveFrom: toDateOnly(structuralEffectiveFrom),
    executedAt: executedAt.toISOString(),
    activationSource,
    skippedApply,
    applyResult: skippedApply ? null : applyResult ?? null,
    applyPlan: skippedApply ? null : applyPlan ?? null,
    preflightWarnings: preflightWarnings ?? [],
  };

  const row = await recordOrgStructureVersionStatusChange(tx, {
    companyId,
    versionId: activatedVersionId,
    fromStatus: activatedVersionStatus,
    toStatus: activatedVersionStatus,
    changedById: actorUserId,
    note: skippedApply
      ? `عملیاتی‌سازی بدون Apply (${operationType})`
      : `عملیاتی‌سازی ساختار (${operationType})`,
    metadata: payload,
  });

  await auditOrgStructureLifecycle(tx, {
    companyId,
    userId: actorUserId,
    action: "ORG_STRUCTURE_VERSION_OPERATIONALLY_ACTIVATED",
    entityType: "ORG_STRUCTURE_VERSION",
    entityId: activatedVersionId,
    oldValues: { operationalOrgStructureVersionId: previousOperationalVersionId },
    newValues: payload,
  });

  return row;
};

export const listCompanyOperationalActivationHistory = async (
  prisma,
  { companyId, limit = 100 },
) => {
  const rows = await prisma.orgStructureVersionStatusHistory.findMany({
    where: {
      companyId,
      metadata: {
        path: ["kind"],
        equals: OPERATIONAL_ACTIVATION_KIND,
      },
    },
    orderBy: { changedAt: "desc" },
    take: limit,
    select: {
      id: true,
      versionId: true,
      changedAt: true,
      changedById: true,
      note: true,
      metadata: true,
      changedBy: {
        select: { person: { select: { firstName: true, lastName: true } } },
      },
      version: {
        select: { versionNumber: true, title: true, status: true, validFrom: true },
      },
    },
  });

  return rows.map((row) => {
    const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
    const person = row.changedBy?.person;
    const actorName = person
      ? [person.firstName, person.lastName].filter(Boolean).join(" ").trim()
      : null;
    return {
      id: row.id,
      changedAt: row.changedAt.toISOString(),
      actorUserId: row.changedById,
      actorName,
      activatedVersionId: row.versionId,
      versionNumber: row.version.versionNumber,
      versionTitle: row.version.title,
      versionStatus: row.version.status,
      versionValidFrom: row.version.validFrom ? toDateOnly(row.version.validFrom) : null,
      ...meta,
    };
  });
};