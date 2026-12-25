import { randomUUID } from "node:crypto";

export const recordOrgStructureVersionStatusChange = async (
  tx,
  {
    companyId,
    versionId,
    fromStatus,
    toStatus,
    changedById,
    note = null,
    metadata = null,
  },
) =>
  tx.orgStructureVersionStatusHistory.create({
    data: {
      id: randomUUID(),
      companyId,
      versionId,
      fromStatus,
      toStatus,
      changedById,
      note,
      metadata: metadata ?? undefined,
    },
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      changedAt: true,
      note: true,
      metadata: true,
      changedById: true,
    },
  });

export const listOrgStructureVersionStatusHistory = async (
  prisma,
  { companyId, versionId },
) =>
  prisma.orgStructureVersionStatusHistory.findMany({
    where: { companyId, versionId },
    orderBy: { changedAt: "asc" },
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      changedAt: true,
      note: true,
      metadata: true,
      changedById: true,
    },
  });