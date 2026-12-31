import { createError } from "../../errors/error.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  assertOrgStructureVersionCreate,
  assertOrgStructureVersionRead,
} from "./org-structure-version.authorization.js";
import { recordOrgStructureVersionStatusChange } from "./org-structure-version-status-history.js";
import {
  assertRestoreFromBaseAllowed,
  runOrgStructureRestorePreflight,
} from "./org-structure-version-restore-conflicts.service.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";
import { captureLiveOrgStructureSnapshot } from "./live-structure-snapshot.capture.js";
import { persistOrgStructureSnapshot } from "./snapshot-persist.js";
import { randomUUID } from "node:crypto";

const versionMetaSelect = {
  id: true,
  companyId: true,
  versionNumber: true,
  title: true,
  description: true,
  status: true,
  source: true,
  captureAsOfDate: true,
  validFrom: true,
  validTo: true,
  resolutionReference: true,
  approvalNote: true,
  createdAt: true,
  createdById: true,
  approvedAt: true,
  approvedById: true,
  publishedAt: true,
  operationalAppliedAt: true,
  baseVersionId: true,
};

const personDisplayName = (user) => {
  if (!user?.person) {
    return null;
  }
  return [user.person.firstName, user.person.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
};

const formatVersionMeta = (row) => ({
  ...row,
  captureAsOfDate: toDateOnly(row.captureAsOfDate),
  validFrom: row.validFrom ? toDateOnly(row.validFrom) : null,
  validTo: row.validTo ? toDateOnly(row.validTo) : null,
  createdAt: row.createdAt?.toISOString?.() ?? row.createdAt,
  approvedAt: row.approvedAt?.toISOString?.() ?? row.approvedAt ?? null,
  publishedAt: row.publishedAt?.toISOString?.() ?? row.publishedAt ?? null,
  operationalAppliedAt:
    row.operationalAppliedAt?.toISOString?.() ?? row.operationalAppliedAt ?? null,
  createdByName: personDisplayName(row.createdBy),
  approvedByName: personDisplayName(row.approvedBy),
});

const enrichVersionWithCompanyPointers = (row, company) => {
  const meta = formatVersionMeta(row);
  const isOperationalForCompany =
    company?.operationalOrgStructureVersionId === row.id;
  const isLatestPublishedForCompany =
    company?.publishedOrgStructureVersionId === row.id;
  const isPendingOperationalActivation =
    (row.status === "PUBLISHED" || row.status === "SUPERSEDED") &&
    !isOperationalForCompany;

  return {
    ...meta,
    isOperationalForCompany,
    isLatestPublishedForCompany,
    isPendingOperationalActivation,
    isCurrentForCompany: isOperationalForCompany,
  };
};

const nextVersionNumber = async (tx, companyId) => {
  const agg = await tx.orgStructureVersion.aggregate({
    where: { companyId },
    _max: { versionNumber: true },
  });
  return (agg._max.versionNumber ?? 0) + 1;
};

export const listOrgStructureVersions = async (
  prisma,
  {
    companyId,
    actorUserId,
    page = 1,
    pageSize = 20,
    search,
    status,
    companyRole,
  },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);

  const company = await prisma.company.findFirst({
    where: { id: companyId },
    select: {
      operationalOrgStructureVersionId: true,
      publishedOrgStructureVersionId: true,
    },
  });

  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const safePageSize = Math.min(Math.max(parseInt(pageSize, 10) || 20, 1), 100);
  const skip = (safePage - 1) * safePageSize;

  const where = { companyId };

  if (status) {
    where.status = status;
  }

  const term = typeof search === "string" ? search.trim() : "";
  if (term) {
    where.OR = [
      { title: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
    ];
  }

  if (companyRole === "operational") {
    if (company?.operationalOrgStructureVersionId) {
      where.id = company.operationalOrgStructureVersionId;
    } else {
      where.id = { in: [] };
    }
  } else if (companyRole === "published") {
    if (company?.publishedOrgStructureVersionId) {
      where.id = company.publishedOrgStructureVersionId;
    } else {
      where.id = { in: [] };
    }
  }

  const [total, rows] = await prisma.$transaction([
    prisma.orgStructureVersion.count({ where }),
    prisma.orgStructureVersion.findMany({
      where,
      orderBy: [{ versionNumber: "desc" }],
      skip,
      take: safePageSize,
      select: {
        ...versionMetaSelect,
        createdBy: {
          select: { person: { select: { firstName: true, lastName: true } } },
        },
        approvedBy: {
          select: { person: { select: { firstName: true, lastName: true } } },
        },
      },
    }),
  ]);

  const operationalVersionId = company?.operationalOrgStructureVersionId ?? null;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));

  return {
    operationalVersionId,
    publishedVersionId: company?.publishedOrgStructureVersionId ?? null,
    currentVersionId: operationalVersionId,
    versions: rows.map((row) => enrichVersionWithCompanyPointers(row, company)),
    meta: {
      page: safePage,
      pageSize: safePageSize,
      total,
      totalPages,
    },
  };
};

export const getOrgStructureVersion = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);

  const row = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: {
      ...versionMetaSelect,
      createdBy: {
        select: { person: { select: { firstName: true, lastName: true } } },
      },
      approvedBy: {
        select: { person: { select: { firstName: true, lastName: true } } },
      },
    },
  });
  if (!row) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  const company = await prisma.company.findFirst({
    where: { id: companyId },
    select: {
      operationalOrgStructureVersionId: true,
      publishedOrgStructureVersionId: true,
    },
  });

  return enrichVersionWithCompanyPointers(row, company);
};

const mapSnapshotRowsToContent = (versionId, companyId, captureAsOfDate, parts) => ({
  versionId,
  companyId,
  captureAsOfDate,
  orgLevels: parts.orgLevels.map((row) => ({
    entityId: row.entityId,
    name: row.name,
    code: row.code,
    rank: row.rank,
    description: row.description,
    isActive: row.isActive,
  })),
  departments: parts.departments.map((row) => ({
    entityId: row.entityId,
    parentEntityId: row.parentEntityId,
    name: row.name,
    code: row.code,
    description: row.description,
    mission: row.mission,
    process: row.process,
    supplementaryDescription: row.supplementaryDescription,
    organizationalLevelEntityId: row.organizationalLevelEntityId,
    orgLevelName: row.orgLevelName,
    orgLevelCode: row.orgLevelCode,
    orgLevelRank: row.orgLevelRank,
    managerPositionEntityId: row.managerPositionEntityId,
    unitRole: row.unitRole,
    isSalesUnit: row.isSalesUnit,
    status: row.status,
  })),
  positions: parts.positions.map((row) => ({
    entityId: row.entityId,
    departmentEntityId: row.departmentEntityId,
    departmentName: row.departmentName,
    title: row.title,
    positionCode: row.positionCode,
    purpose: row.purpose,
    description: row.description,
    positionType: row.positionType,
    managementLevel: row.managementLevel,
    capacity: row.capacity,
    isManagerial: row.isManagerial,
    status: row.status,
    responsibilities: row.responsibilities,
    authorities: row.authorities,
    conditions: row.conditions,
  })),
  positionRelations: parts.positionRelations.map((row) => ({
    entityId: row.entityId,
    parentPositionEntityId: row.parentPositionEntityId,
    childPositionEntityId: row.childPositionEntityId,
    parentPositionTitle: row.parentPositionTitle,
    childPositionTitle: row.childPositionTitle,
    relationType: row.relationType,
    isPrimary: row.isPrimary,
    startDate: toDateOnly(row.startDate),
    endDate: row.endDate ? toDateOnly(row.endDate) : null,
    status: row.status,
  })),
  jobFamilies: parts.jobFamilies.map((row) => ({
    entityId: row.entityId,
    parentEntityId: row.parentEntityId,
    name: row.name,
    code: row.code,
    description: row.description,
    status: row.status,
  })),
  jobLevels: parts.jobLevels.map((row) => ({
    entityId: row.entityId,
    name: row.name,
    code: row.code,
    rank: row.rank,
    description: row.description,
  })),
  jobs: parts.jobs.map((row) => ({
    entityId: row.entityId,
    jobFamilyEntityId: row.jobFamilyEntityId,
    jobFamilyName: row.jobFamilyName,
    jobLevelEntityId: row.jobLevelEntityId,
    jobLevelName: row.jobLevelName,
    parentJobEntityId: row.parentJobEntityId,
    title: row.title,
    code: row.code,
    purpose: row.purpose,
    supplementaryDescription: row.supplementaryDescription,
    qualificationConditions: row.qualificationConditions,
    status: row.status,
  })),
  positionJobLinks: parts.positionJobLinks.map((row) => ({
    positionEntityId: row.positionEntityId,
    jobEntityId: row.jobEntityId,
    positionTitle: row.positionTitle,
    jobTitle: row.jobTitle,
    validFrom: toDateOnly(row.validFrom),
    validTo: row.validTo ? toDateOnly(row.validTo) : null,
    employeeCountAtCapture: row.employeeCountAtCapture,
  })),
  employeePositionAssignments: (parts.employeePositionAssignments ?? []).map((row) => ({
    id: row.id,
    employeeId: row.employeeId,
    employeeDisplayName: row.employeeDisplayName,
    employeeCode: row.employeeCode ?? null,
    positionEntityId: row.positionEntityId,
    workDepartmentEntityId: row.workDepartmentEntityId ?? null,
    assignmentType: row.assignmentType,
    isPrimary: row.isPrimary,
    startDate: toDateOnly(row.startDate),
    endDate: row.endDate ? toDateOnly(row.endDate) : null,
    status: row.status,
    sourceLiveAssignmentId: row.sourceLiveAssignmentId ?? null,
    provenance: row.provenance,
  })),
  employeeJobAssignments: (parts.employeeJobAssignments ?? []).map((row) => ({
    id: row.id,
    employeeId: row.employeeId,
    employeeDisplayName: row.employeeDisplayName,
    employeeCode: row.employeeCode ?? null,
    jobEntityId: row.jobEntityId,
    isPrimary: row.isPrimary,
    startDate: toDateOnly(row.startDate),
    endDate: row.endDate ? toDateOnly(row.endDate) : null,
    status: row.status,
    sourceLiveAssignmentId: row.sourceLiveAssignmentId ?? null,
    provenance: row.provenance,
  })),
});

const assignmentSnapshotRowsForPersist = (content) => ({
  employeePositionAssignments: (content.employeePositionAssignments ?? []).map((row) => ({
    employeeId: row.employeeId,
    employeeDisplayName: row.employeeDisplayName,
    employeeCode: row.employeeCode ?? null,
    positionEntityId: row.positionEntityId,
    workDepartmentEntityId: row.workDepartmentEntityId ?? null,
    assignmentType: row.assignmentType,
    isPrimary: row.isPrimary,
    startDate: row.startDate,
    endDate: row.endDate ?? null,
    status: row.status,
    sourceLiveAssignmentId: null,
    provenance: "BASE_COPY",
  })),
  employeeJobAssignments: (content.employeeJobAssignments ?? []).map((row) => ({
    employeeId: row.employeeId,
    employeeDisplayName: row.employeeDisplayName,
    employeeCode: row.employeeCode ?? null,
    jobEntityId: row.jobEntityId,
    isPrimary: row.isPrimary,
    startDate: row.startDate,
    endDate: row.endDate ?? null,
    status: row.status,
    sourceLiveAssignmentId: null,
    provenance: "BASE_COPY",
  })),
});

/** بارگذاری Snapshot نسخه (بدون بررسی مجوز — فقط برای مسیرهای داخلی گردش‌کار). */
export const loadOrgStructureVersionSnapshotContent = async (
  prisma,
  { companyId, versionId },
) => {
  const header = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: { id: true, captureAsOfDate: true },
  });
  if (!header) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  const [
    orgLevels,
    departments,
    positions,
    positionRelations,
    jobFamilies,
    jobLevels,
    jobs,
    positionJobLinks,
    employeePositionAssignments,
    employeeJobAssignments,
  ] = await Promise.all([
    prisma.orgStructureVersionOrgLevel.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionDepartment.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionPosition.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionPositionRelation.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionJobFamily.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionJobLevel.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionJob.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionPositionJobLink.findMany({ where: { versionId, companyId } }),
    prisma.orgStructureVersionEmployeePositionAssignment.findMany({
      where: { versionId, companyId },
      orderBy: [{ employeeId: "asc" }, { startDate: "asc" }],
    }),
    prisma.orgStructureVersionEmployeeJobAssignment.findMany({
      where: { versionId, companyId },
      orderBy: [{ employeeId: "asc" }, { startDate: "asc" }],
    }),
  ]);

  return mapSnapshotRowsToContent(versionId, companyId, toDateOnly(header.captureAsOfDate), {
    orgLevels,
    departments,
    positions,
    positionRelations,
    jobFamilies,
    jobLevels,
    jobs,
    positionJobLinks,
    employeePositionAssignments,
    employeeJobAssignments,
  });
};

/**
 * محتوای نسخه فقط از جداول Snapshot — بدون join به جداول زنده.
 */
export const getOrgStructureVersionContent = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);
  return loadOrgStructureVersionSnapshotContent(prisma, { companyId, versionId });
};

export const createOrgStructureVersionFromLive = async (
  prisma,
  {
    companyId,
    actorUserId,
    title,
    description = null,
    captureAsOfDate = null,
    resolutionReference = null,
    validFrom = null,
  },
) => {
  await assertOrgStructureVersionCreate(prisma, actorUserId, companyId);

  const captureCompletedAt = new Date();
  const payload = await captureLiveOrgStructureSnapshot(prisma, {
    companyId,
    asOfDate: captureAsOfDate ?? captureCompletedAt,
  });

  return prisma.$transaction(async (tx) => {
    const versionId = randomUUID();
    const versionNumber = await nextVersionNumber(tx, companyId);

    const version = await tx.orgStructureVersion.create({
      data: {
        id: versionId,
        companyId,
        versionNumber,
        title: title.trim(),
        description,
        status: "PROPOSED",
        source: "LIVE_STRUCTURE",
        captureAsOfDate: parseDate(payload.captureAsOfDate),
        validFrom: validFrom ? parseDate(validFrom) : null,
        resolutionReference,
        createdById: actorUserId,
        liveCaptureCompletedAt: captureCompletedAt,
      },
      select: versionMetaSelect,
    });

    await persistOrgStructureSnapshot(tx, {
      companyId,
      versionId,
      payload,
    });

    await recordOrgStructureVersionStatusChange(tx, {
      companyId,
      versionId,
      fromStatus: null,
      toStatus: "PROPOSED",
      changedById: actorUserId,
      metadata: { source: "LIVE_STRUCTURE" },
    });

    await auditOrgStructureLifecycle(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_CREATED",
      entityType: "ORG_STRUCTURE_VERSION",
      entityId: versionId,
      newValues: {
        versionNumber,
        source: "LIVE_STRUCTURE",
        captureAsOfDate: payload.captureAsOfDate,
        title: version.title,
      },
    });

    return formatVersionMeta(version);
  });
};

export const createOrgStructureVersionFromBase = async (
  prisma,
  {
    companyId,
    actorUserId,
    baseVersionId,
    title,
    description = null,
    resolutionReference = null,
    validFrom = null,
  },
) => {
  await assertOrgStructureVersionCreate(prisma, actorUserId, companyId);

  const base = await prisma.orgStructureVersion.findFirst({
    where: { id: baseVersionId, companyId },
    select: { id: true, captureAsOfDate: true, versionNumber: true },
  });
  if (!base) {
    throw createError("نسخه مبنا پیدا نشد", 404, "ORG_STRUCTURE_BASE_VERSION_NOT_FOUND");
  }

  const content = await getOrgStructureVersionContent(prisma, {
    companyId,
    versionId: baseVersionId,
    actorUserId,
  });

  const payload = {
    captureAsOfDate: content.captureAsOfDate,
    orgLevels: content.orgLevels,
    departments: content.departments,
    positions: content.positions,
    positionRelations: content.positionRelations,
    jobFamilies: content.jobFamilies,
    jobLevels: content.jobLevels,
    jobs: content.jobs,
    positionJobLinks: content.positionJobLinks,
    ...assignmentSnapshotRowsForPersist(content),
  };

  const restorePreflight = await runOrgStructureRestorePreflight(prisma, {
    companyId,
    content: payload,
  });
  assertRestoreFromBaseAllowed(restorePreflight);

  return prisma.$transaction(async (tx) => {
    const versionId = randomUUID();
    const versionNumber = await nextVersionNumber(tx, companyId);

    const version = await tx.orgStructureVersion.create({
      data: {
        id: versionId,
        companyId,
        versionNumber,
        title: title.trim(),
        description,
        status: "PROPOSED",
        source: "BASE_VERSION",
        captureAsOfDate: parseDate(payload.captureAsOfDate),
        validFrom: validFrom ? parseDate(validFrom) : null,
        resolutionReference,
        createdById: actorUserId,
        baseVersionId,
      },
      select: versionMetaSelect,
    });

    await persistOrgStructureSnapshot(tx, {
      companyId,
      versionId,
      payload,
    });

    await recordOrgStructureVersionStatusChange(tx, {
      companyId,
      versionId,
      fromStatus: null,
      toStatus: "PROPOSED",
      changedById: actorUserId,
      metadata: { source: "BASE_VERSION", baseVersionId },
    });

    await auditOrgStructureLifecycle(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_CREATED",
      entityType: "ORG_STRUCTURE_VERSION",
      entityId: versionId,
      newValues: {
        versionNumber,
        source: "BASE_VERSION",
        baseVersionId,
        baseVersionNumber: base.versionNumber,
        title: version.title,
      },
    });

    return formatVersionMeta(version);
  });
};

export const createOrgStructureVersionFromBlank = async (
  prisma,
  {
    companyId,
    actorUserId,
    title,
    description = null,
    captureAsOfDate = null,
    resolutionReference = null,
    validFrom = null,
  },
) => {
  await assertOrgStructureVersionCreate(prisma, actorUserId, companyId);

  const captureDate = captureAsOfDate ?? calendarTodayIso();
  const payload = {
    captureAsOfDate: captureDate,
    orgLevels: [],
    departments: [],
    positions: [],
    positionRelations: [],
    jobFamilies: [],
    jobLevels: [],
    jobs: [],
    positionJobLinks: [],
    employeePositionAssignments: [],
    employeeJobAssignments: [],
  };

  return prisma.$transaction(async (tx) => {
    const versionId = randomUUID();
    const versionNumber = await nextVersionNumber(tx, companyId);

    const version = await tx.orgStructureVersion.create({
      data: {
        id: versionId,
        companyId,
        versionNumber,
        title: title.trim(),
        description,
        status: "PROPOSED",
        source: "BLANK",
        captureAsOfDate: parseDate(captureDate),
        validFrom: validFrom ? parseDate(validFrom) : null,
        resolutionReference,
        createdById: actorUserId,
      },
      select: versionMetaSelect,
    });

    await persistOrgStructureSnapshot(tx, {
      companyId,
      versionId,
      payload,
      versionStatus: "PROPOSED",
    });

    await recordOrgStructureVersionStatusChange(tx, {
      companyId,
      versionId,
      fromStatus: null,
      toStatus: "PROPOSED",
      changedById: actorUserId,
      metadata: { source: "BLANK" },
    });

    await auditOrgStructureLifecycle(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_CREATED",
      entityType: "ORG_STRUCTURE_VERSION",
      entityId: versionId,
      newValues: {
        versionNumber,
        source: "BLANK",
        captureAsOfDate: payload.captureAsOfDate,
        title: version.title,
      },
    });

    return formatVersionMeta(version);
  });
};