import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";

const linkSelect = {
  id: true,
  companyId: true,
  positionId: true,
  jobId: true,
  isPrimary: true,
  requiredExperience: true,
  allocationPercentage: true,
  description: true,
  position: { select: { id: true, title: true, positionCode: true } },
  job: { select: { id: true, title: true, jobCode: true } },
};

const mapLink = (row) => ({
  ...row,
  allocationPercentage: row.allocationPercentage?.toString?.() ?? row.allocationPercentage ?? null,
});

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
  throw error;
};

export const listPositionJobRequirements = async (
  prisma,
  { userId, companyId, positionId, jobId },
) => {
  await assertActorRead(prisma, userId, companyId);

  const where = { companyId };
  if (positionId) where.positionId = positionId;
  if (jobId) where.jobId = jobId;

  const rows = await prisma.positionJobRequirement.findMany({
    where,
    select: linkSelect,
    orderBy: [{ positionId: "asc" }, { jobId: "asc" }],
  });

  return rows.map(mapLink);
};

export const createPositionJobRequirement = async (
  prisma,
  { userId, companyId, positionId, jobId, data },
) => {
  await assertActorWrite(prisma, userId, companyId);
  await assertPositionAndJob(prisma, companyId, positionId, jobId);

  if (data.isPrimary) {
    await prisma.positionJobRequirement.updateMany({
      where: { companyId, positionId, isPrimary: true },
      data: { isPrimary: false },
    });
  }

  try {
    const created = await prisma.positionJobRequirement.create({
      data: {
        companyId,
        positionId,
        jobId,
        isPrimary: data.isPrimary ?? false,
        requiredExperience: data.requiredExperience ?? null,
        allocationPercentage: data.allocationPercentage ?? null,
        description: data.description ?? null,
      },
      select: linkSelect,
    });
    return mapLink(created);
  } catch (error) {
    handleDbError(error);
  }
};

export const updatePositionJobRequirement = async (
  prisma,
  { userId, companyId, linkId, patch },
) => {
  await assertActorWrite(prisma, userId, companyId);

  const existing = await prisma.positionJobRequirement.findFirst({
    where: { id: linkId, companyId },
    select: { id: true, positionId: true },
  });
  if (!existing) {
    throw createError("ارتباط پست و شغل پیدا نشد", 404, "POSITION_JOB_REQUIREMENT_NOT_FOUND");
  }

  if (patch.isPrimary === true) {
    await prisma.positionJobRequirement.updateMany({
      where: {
        companyId,
        positionId: existing.positionId,
        isPrimary: true,
        id: { not: linkId },
      },
      data: { isPrimary: false },
    });
  }

  try {
    const updated = await prisma.positionJobRequirement.update({
      where: { id: linkId },
      data: {
        ...(patch.isPrimary !== undefined ? { isPrimary: patch.isPrimary } : {}),
        ...(patch.requiredExperience !== undefined
          ? { requiredExperience: patch.requiredExperience }
          : {}),
        ...(patch.allocationPercentage !== undefined
          ? { allocationPercentage: patch.allocationPercentage }
          : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
      },
      select: linkSelect,
    });
    return mapLink(updated);
  } catch (error) {
    handleDbError(error);
  }
};

export const deletePositionJobRequirement = async (
  prisma,
  { userId, companyId, linkId },
) => {
  await assertActorWrite(prisma, userId, companyId);

  const existing = await prisma.positionJobRequirement.findFirst({
    where: { id: linkId, companyId },
    select: { id: true },
  });
  if (!existing) {
    throw createError("ارتباط پست و شغل پیدا نشد", 404, "POSITION_JOB_REQUIREMENT_NOT_FOUND");
  }

  await prisma.positionJobRequirement.delete({ where: { id: linkId } });
  return { id: linkId, deleted: true };
};