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

const personDisplayName = (user) => {
  if (!user?.person) {
    return null;
  }
  return [user.person.firstName, user.person.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
};

export const formatOrgStructureVersionStatusHistoryRow = (row) => ({
  id: row.id,
  fromStatus: row.fromStatus,
  toStatus: row.toStatus,
  changedAt: row.changedAt?.toISOString?.() ?? row.changedAt,
  note: row.note,
  metadata: row.metadata ?? null,
  changedById: row.changedById,
  actorName: personDisplayName(row.changedBy),
});

export const listOrgStructureVersionStatusHistory = async (
  prisma,
  { companyId, versionId },
) => {
  const rows = await prisma.orgStructureVersionStatusHistory.findMany({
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
      changedBy: {
        select: { person: { select: { firstName: true, lastName: true } } },
      },
    },
  });
  return rows.map(formatOrgStructureVersionStatusHistoryRow);
};