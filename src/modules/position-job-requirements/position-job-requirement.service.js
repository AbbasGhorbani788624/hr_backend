import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  calendarTodayIso,
  parseDate,
  toWesternDigits,
} from "../../utils/dates.js";
import {
  assertValidIntervalBounds,
  intervalsOverlap,
  isIntervalValidOnDate,
} from "../shared/date-interval.js";
import {
  POSITION_JOB_LINK_STATUS,
  resolvePositionJobLinkLifecycleStatus,
} from "./position-job-link-lifecycle.js";

const linkSelect = {
  id: true,
  companyId: true,
  positionId: true,
  jobId: true,
  isPrimary: true,
  validFrom: true,
  validTo: true,
  requiredExperience: true,
  allocationPercentage: true,
  description: true,
  position: { select: { id: true, title: true, positionCode: true } },
  job: { select: { id: true, title: true, code: true } },
};

const mapLink = (row) => ({
  ...row,
  validFrom: toDateOnly(row.validFrom),
  validTo: row.validTo ? toDateOnly(row.validTo) : null,
  allocationPercentage: row.allocationPercentage?.toString?.() ?? row.allocationPercentage ?? null,
});

const defaultValidFrom = () => calendarTodayIso();

const parseBoundaryDate = (value, fieldName) => {
  if (value == null) {
    return null;
  }
  const normalized = toDateOnly(toWesternDigits(value));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw createError(`فرمت ${fieldName} نامعتبر است`, 400, "INVALID_DATE");
  }
  return parseDate(normalized);
};

const normalizeOptionalInt = (value) => {
  if (value == null || value === "") {
    return null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  const parsed = Number.parseInt(toWesternDigits(String(value)).trim(), 10);
  return Number.isNaN(parsed) ? null : parsed;
};

const normalizeOptionalDecimal = (value) => {
  if (value == null || value === "") {
    return null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  const parsed = Number.parseFloat(toWesternDigits(String(value)).trim());
  return Number.isNaN(parsed) ? null : parsed;
};

const normalizeUuid = (value, fieldName) => {
  const normalized = toWesternDigits(String(value ?? "")).trim();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      normalized,
    )
  ) {
    throw createError(`فرمت ${fieldName} نامعتبر است`, 400, "INVALID_UUID");
  }
  return normalized;
};

const assertActorRead = async (tx, userId, companyId) =>
  assertOrganizationPermission(tx, userId, companyId, PERMISSIONS.POSITIONS_READ);

const assertActorWrite = async (tx, userId, companyId) =>
  assertOrganizationPermission(tx, userId, companyId, PERMISSIONS.POSITIONS_WRITE);

const assertPositionAndJob = async (tx, companyId, positionId, jobId) => {
  const [position, job] = await Promise.all([
    tx.position.findFirst({
      where: { id: positionId, companyId, status: "ACTIVE" },
      select: { id: true },
    }),
    tx.job.findFirst({
      where: { id: jobId, companyId, status: "ACTIVE" },
      select: { id: true },
    }),
  ]);

  if (!position) {
    throw createError("پست پیدا نشد یا فعال نیست", 404, "POSITION_NOT_FOUND");
  }
  if (!job) {
    throw createError("شغل پیدا نشد یا فعال نیست", 404, "JOB_NOT_FOUND");
  }
};

const assertNoPairOverlap = async (
  tx,
  { companyId, positionId, jobId, interval, excludeId },
) => {
  const peers = await tx.positionJobRequirement.findMany({
    where: {
      companyId,
      positionId,
      jobId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, validFrom: true, validTo: true },
  });
  for (const peer of peers) {
    if (intervalsOverlap(interval, peer)) {
      throw createError(
        "بازه اعتبار با ارتباط موجود هم‌پوشانی دارد",
        409,
        "POSITION_JOB_REQUIREMENT_OVERLAP",
      );
    }
  }
};

const demoteOverlappingPrimary = async (
  tx,
  { companyId, positionId, interval, excludeId },
) => {
  const peers = await tx.positionJobRequirement.findMany({
    where: {
      companyId,
      positionId,
      isPrimary: true,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, validFrom: true, validTo: true },
  });
  for (const peer of peers) {
    if (intervalsOverlap(interval, peer)) {
      await tx.positionJobRequirement.update({
        where: { id: peer.id },
        data: { isPrimary: false },
      });
    }
  }
};

const handleDbError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "این ارتباط پست و شغل قبلاً ثبت شده است",
      409,
      "POSITION_JOB_REQUIREMENT_DUPLICATE",
    );
  }
  if (error?.code === "P2003") {
    throw createError("ارجاع نامعتبر است", 400, "INVALID_POSITION_JOB_REFERENCE");
  }
  if (error?.code === "23P01" || error?.message?.includes("position_job_requirements_no_overlap")) {
    throw createError(
      "بازه اعتبار با ارتباط موجود هم‌پوشانی دارد",
      409,
      "POSITION_JOB_REQUIREMENT_OVERLAP",
    );
  }
  if (error?.message?.includes("position_job_requirements_primary_no_overlap")) {
    throw createError(
      "فقط یک ارتباط اصلی پست می‌تواند در هر بازه زمانی فعال باشد",
      409,
      "POSITION_JOB_REQUIREMENT_PRIMARY_OVERLAP",
    );
  }
  throw error;
};

export const listPositionJobRequirements = async (
  prisma,
  { userId, companyId, positionId, jobId, asOfDate, includeHistory = false },
) => {
  await assertActorRead(prisma, userId, companyId);

  const where = { companyId };
  if (positionId) where.positionId = positionId;
  if (jobId) where.jobId = jobId;

  let rows = await prisma.positionJobRequirement.findMany({
    where,
    select: linkSelect,
    orderBy: [{ positionId: "asc" }, { jobId: "asc" }, { validFrom: "desc" }],
  });

  const effectiveAsOf = asOfDate ?? (includeHistory ? null : defaultValidFrom());
  if (effectiveAsOf) {
    rows = rows.filter((row) => isIntervalValidOnDate(row, effectiveAsOf));
  }

  const asOfForStatus = effectiveAsOf ?? calendarTodayIso();
  return rows.map((row) => {
    const mapped = mapLink(row);
    return {
      ...mapped,
      lifecycleStatus: resolvePositionJobLinkLifecycleStatus(
        mapped,
        asOfForStatus,
      ),
    };
  });
};

export const createPositionJobRequirement = async (
  prisma,
  { userId, companyId, positionId, jobId, data, ipAddress = null },
) => {
  await assertActorWrite(prisma, userId, companyId);
  positionId = normalizeUuid(positionId, "positionId");
  jobId = normalizeUuid(jobId, "jobId");
  await assertPositionAndJob(prisma, companyId, positionId, jobId);

  const validFrom = parseBoundaryDate(data.validFrom ?? defaultValidFrom(), "validFrom");
  const validTo = parseBoundaryDate(data.validTo ?? null, "validTo");
  const interval = { validFrom, validTo };
  assertValidIntervalBounds(interval);
  await assertNoPairOverlap(prisma, {
    companyId,
    positionId,
    jobId,
    interval,
  });

  if (data.isPrimary) {
    await demoteOverlappingPrimary(prisma, {
      companyId,
      positionId,
      interval,
    });
  }

  try {
    const created = await prisma.positionJobRequirement.create({
      data: {
        companyId,
        positionId,
        jobId,
        isPrimary: data.isPrimary ?? false,
        validFrom,
        validTo,
        requiredExperience: normalizeOptionalInt(data.requiredExperience),
        allocationPercentage: normalizeOptionalDecimal(data.allocationPercentage),
        description:
          typeof data.description === "string" && data.description.trim()
            ? data.description.trim()
            : null,
      },
      select: linkSelect,
    });
    await writeAuditLog(prisma, {
      companyId,
      userId,
      action: "POSITION_JOB_REQUIREMENT_CREATED",
      entityType: "POSITION_JOB_REQUIREMENT",
      entityId: created.id,
      newValues: {
        positionId,
        jobId,
        validFrom,
        validTo,
        isPrimary: created.isPrimary,
      },
      ipAddress,
    });
    return mapLink(created);
  } catch (error) {
    handleDbError(error);
  }
};

export const updatePositionJobRequirement = async (
  prisma,
  { userId, companyId, linkId, patch, ipAddress = null },
) => {
  await assertActorWrite(prisma, userId, companyId);

  const existing = await prisma.positionJobRequirement.findFirst({
    where: { id: linkId, companyId },
    select: {
      id: true,
      positionId: true,
      jobId: true,
      validFrom: true,
      validTo: true,
    },
  });
  if (!existing) {
    throw createError("ارتباط پست و شغل پیدا نشد", 404, "POSITION_JOB_REQUIREMENT_NOT_FOUND");
  }

  const validFrom =
    patch.validFrom !== undefined
      ? parseBoundaryDate(patch.validFrom, "validFrom")
      : existing.validFrom;
  const validTo =
    patch.validTo !== undefined
      ? parseBoundaryDate(patch.validTo, "validTo")
      : existing.validTo;
  const interval = { validFrom, validTo };
  assertValidIntervalBounds(interval);
  await assertNoPairOverlap(prisma, {
    companyId,
    positionId: existing.positionId,
    jobId: existing.jobId,
    interval,
    excludeId: linkId,
  });

  if (patch.isPrimary === true) {
    await demoteOverlappingPrimary(prisma, {
      companyId,
      positionId: existing.positionId,
      interval,
      excludeId: linkId,
    });
  }

  try {
    const updated = await prisma.positionJobRequirement.update({
      where: { id: linkId },
      data: {
        ...(patch.isPrimary !== undefined ? { isPrimary: patch.isPrimary } : {}),
        ...(patch.validFrom !== undefined ? { validFrom } : {}),
        ...(patch.validTo !== undefined ? { validTo } : {}),
        ...(patch.requiredExperience !== undefined
          ? { requiredExperience: normalizeOptionalInt(patch.requiredExperience) }
          : {}),
        ...(patch.allocationPercentage !== undefined
          ? {
              allocationPercentage: normalizeOptionalDecimal(
                patch.allocationPercentage,
              ),
            }
          : {}),
        ...(patch.description !== undefined
          ? {
              description:
                typeof patch.description === "string" && patch.description.trim()
                  ? patch.description.trim()
                  : null,
            }
          : {}),
      },
      select: linkSelect,
    });
    await writeAuditLog(prisma, {
      companyId,
      userId,
      action: "POSITION_JOB_REQUIREMENT_UPDATED",
      entityType: "POSITION_JOB_REQUIREMENT",
      entityId: linkId,
      oldValues: {
        validFrom: toDateOnly(existing.validFrom),
        validTo: existing.validTo ? toDateOnly(existing.validTo) : null,
      },
      newValues: {
        validFrom,
        validTo,
        ...(patch.isPrimary !== undefined ? { isPrimary: patch.isPrimary } : {}),
      },
      ipAddress,
    });
    return mapLink(updated);
  } catch (error) {
    handleDbError(error);
  }
};

export const endPositionJobRequirement = async (
  prisma,
  { userId, companyId, linkId, validTo, ipAddress = null },
) => {
  await assertActorWrite(prisma, userId, companyId);

  const existing = await prisma.positionJobRequirement.findFirst({
    where: { id: linkId, companyId },
    select: { id: true, validFrom: true, validTo: true },
  });
  if (!existing) {
    throw createError("ارتباط پست و شغل پیدا نشد", 404, "POSITION_JOB_REQUIREMENT_NOT_FOUND");
  }

  const asOf = defaultValidFrom();
  const requestedEnd = validTo ?? asOf;
  let endDate = parseBoundaryDate(requestedEnd, "validTo");
  const startOnly = toDateOnly(existing.validFrom);
  if (toDateOnly(endDate) < startOnly) {
    endDate = parseBoundaryDate(startOnly, "validTo");
  }
  assertValidIntervalBounds({
    validFrom: existing.validFrom,
    validTo: endDate,
  });

  if (existing.validTo && toDateOnly(existing.validTo) <= toDateOnly(endDate)) {
    throw createError(
      "ارتباط از قبل پایان یافته است",
      409,
      "POSITION_JOB_REQUIREMENT_ALREADY_ENDED",
    );
  }

  const updated = await prisma.positionJobRequirement.update({
    where: { id: linkId },
    data: { validTo: endDate },
    select: linkSelect,
  });
  await writeAuditLog(prisma, {
    companyId,
    userId,
    action: "POSITION_JOB_REQUIREMENT_ENDED",
    entityType: "POSITION_JOB_REQUIREMENT",
    entityId: linkId,
    oldValues: { validTo: existing.validTo ? toDateOnly(existing.validTo) : null },
    newValues: { validTo: endDate },
    ipAddress,
  });
  return mapLink(updated);
};

export const hardDeletePositionJobRequirement = async (
  prisma,
  { userId, companyId, linkId, ipAddress = null },
) => {
  await assertActorWrite(prisma, userId, companyId);

  const existing = await prisma.positionJobRequirement.findFirst({
    where: { id: linkId, companyId },
    select: { id: true },
  });
  if (!existing) {
    throw createError("ارتباط پست و شغل پیدا نشد", 404, "POSITION_JOB_REQUIREMENT_NOT_FOUND");
  }

  await prisma.positionJobRequirement.delete({
    where: { id: linkId },
  });

  await writeAuditLog(prisma, {
    companyId,
    userId,
    action: "POSITION_JOB_REQUIREMENT_DELETED",
    entityType: "POSITION_JOB_REQUIREMENT",
    entityId: linkId,
    oldValues: { id: linkId },
    ipAddress,
  });

  return { id: linkId, deleted: true };
};

/** بازگشایی اعتبار: validTo را null می‌کند (فقط وضعیت EXPIRED). */
export const reactivatePositionJobRequirement = async (
  prisma,
  { userId, companyId, linkId, ipAddress = null },
) => {
  await assertActorWrite(prisma, userId, companyId);

  const existing = await prisma.positionJobRequirement.findFirst({
    where: { id: linkId, companyId },
    select: {
      id: true,
      positionId: true,
      jobId: true,
      validFrom: true,
      validTo: true,
    },
  });
  if (!existing) {
    throw createError(
      "ارتباط پست و شغل پیدا نشد",
      404,
      "POSITION_JOB_REQUIREMENT_NOT_FOUND",
    );
  }

  const status = resolvePositionJobLinkLifecycleStatus(
    {
      validFrom: toDateOnly(existing.validFrom),
      validTo: existing.validTo ? toDateOnly(existing.validTo) : null,
    },
    defaultValidFrom(),
  );

  if (status !== POSITION_JOB_LINK_STATUS.EXPIRED) {
    throw createError(
      "فقط ارتباط پایان‌یافته قابل فعال‌سازی مجدد است",
      409,
      "POSITION_JOB_REQUIREMENT_NOT_EXPIRED",
    );
  }

  return updatePositionJobRequirement(prisma, {
    userId,
    companyId,
    linkId,
    patch: { validTo: null },
    ipAddress,
  });
};

/** پایان اعتبار — معادل غیرفعال‌سازی */
export const deletePositionJobRequirement = async (
  prisma,
  { userId, companyId, linkId, validTo },
) => {
  const result = await endPositionJobRequirement(prisma, {
    userId,
    companyId,
    linkId,
    validTo: validTo ?? defaultValidFrom(),
  });
  return { id: result.id, ended: true, validTo: result.validTo };
};