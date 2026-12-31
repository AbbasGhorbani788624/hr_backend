import { randomUUID } from "node:crypto";
import { ensureDefaultOrganizationalLevels } from "../departments/organizational-level.service.js";

/** رده‌های ساختار فعال شرکت را برای ذخیره در snapshot نسخه آماده می‌کند. */
export const loadLiveOrgLevelsForSnapshot = async (client, companyId) => {
  await ensureDefaultOrganizationalLevels(client, companyId);
  const rows = await client.departmentOrganizationalLevel.findMany({
    where: { companyId },
    select: {
      id: true,
      name: true,
      code: true,
      rank: true,
      description: true,
      isActive: true,
    },
    orderBy: { rank: "asc" },
  });

  return rows.map((row) => ({
    entityId: row.id,
    name: row.name,
    code: row.code,
    rank: row.rank,
    description: row.description,
    isActive: row.isActive,
  }));
};

export const insertSnapshotOrgLevels = async (tx, { companyId, versionId, orgLevels }) => {
  if (!orgLevels?.length) {
    return;
  }
  await tx.orgStructureVersionOrgLevel.createMany({
    data: orgLevels.map((row) => ({
      id: randomUUID(),
      versionId,
      companyId,
      entityId: row.entityId,
      name: row.name,
      code: row.code,
      rank: row.rank,
      description: row.description,
      isActive: row.isActive,
    })),
  });
};

/** دسته‌های شغلی ساختار فعال برای snapshot نسخه. */
export const loadLiveJobFamiliesForSnapshot = async (client, companyId) => {
  const rows = await client.jobFamily.findMany({
    where: { companyId },
    select: {
      id: true,
      parentId: true,
      name: true,
      code: true,
      description: true,
      status: true,
    },
    orderBy: { name: "asc" },
  });

  return rows.map((row) => ({
    entityId: row.id,
    parentEntityId: row.parentId,
    name: row.name,
    code: row.code,
    description: row.description,
    status: row.status,
  }));
};

/** سطوح شغلی ساختار فعال برای snapshot نسخه. */
export const loadLiveJobLevelsForSnapshot = async (client, companyId) => {
  const rows = await client.jobLevel.findMany({
    where: { companyId },
    select: {
      id: true,
      name: true,
      code: true,
      rank: true,
      description: true,
    },
    orderBy: { rank: "asc" },
  });

  return rows.map((row) => ({
    entityId: row.id,
    name: row.name,
    code: row.code,
    rank: row.rank,
    description: row.description,
  }));
};

export const insertSnapshotJobFamilies = async (tx, { companyId, versionId, jobFamilies }) => {
  if (!jobFamilies?.length) {
    return;
  }
  await tx.orgStructureVersionJobFamily.createMany({
    data: jobFamilies.map((row) => ({
      id: randomUUID(),
      versionId,
      companyId,
      entityId: row.entityId,
      parentEntityId: row.parentEntityId,
      name: row.name,
      code: row.code,
      description: row.description,
      status: row.status,
    })),
  });
};

export const insertSnapshotJobLevels = async (tx, { companyId, versionId, jobLevels }) => {
  if (!jobLevels?.length) {
    return;
  }
  await tx.orgStructureVersionJobLevel.createMany({
    data: jobLevels.map((row) => ({
      id: randomUUID(),
      versionId,
      companyId,
      entityId: row.entityId,
      name: row.name,
      code: row.code,
      rank: row.rank,
      description: row.description,
    })),
  });
};