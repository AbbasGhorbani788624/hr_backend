import { createError } from "../../errors/error.js";

const defaultStartDate = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

const assertSameCompanyPosition = async (tx, companyId, positionId, label) => {
  const row = await tx.position.findFirst({
    where: { id: positionId, companyId, status: "ACTIVE" },
    select: { id: true, title: true },
  });
  if (!row) {
    throw createError(
      `${label} پیدا نشد یا غیرفعال است`,
      400,
      "POSITION_NOT_FOUND",
    );
  }
  return row;
};

const collectDescendantPositionIds = async (tx, companyId, rootPositionId) => {
  const descendants = new Set();
  let frontier = [rootPositionId];

  while (frontier.length > 0) {
    const relations = await tx.positionRelation.findMany({
      where: {
        companyId,
        status: "ACTIVE",
        relationType: "MANAGERIAL",
        isPrimary: true,
        parentPositionId: { in: frontier },
      },
      select: { childPositionId: true },
    });

    const next = [];
    for (const rel of relations) {
      if (!descendants.has(rel.childPositionId)) {
        descendants.add(rel.childPositionId);
        next.push(rel.childPositionId);
      }
    }
    frontier = next;
  }

  return descendants;
};

const assertNoCycle = async (tx, companyId, childPositionId, parentPositionId) => {
  const descendants = await collectDescendantPositionIds(
    tx,
    companyId,
    childPositionId,
  );
  if (descendants.has(parentPositionId)) {
    throw createError(
      "پست بالادست نمی‌تواند زیرمجموعهٔ این پست باشد",
      409,
      "POSITION_RELATION_CYCLE",
    );
  }
};

export const upsertPrimaryManagerialParent = async (
  tx,
  { companyId, childPositionId, parentPositionId },
) => {
  if (parentPositionId == null || parentPositionId === "") {
    await tx.positionRelation.updateMany({
      where: {
        companyId,
        childPositionId,
        relationType: "MANAGERIAL",
        isPrimary: true,
        status: "ACTIVE",
      },
      data: { status: "INACTIVE" },
    });
    return null;
  }

  if (parentPositionId === childPositionId) {
    throw createError(
      "پست نمی‌تواند بالادست خودش باشد",
      400,
      "POSITION_RELATION_SELF",
    );
  }

  await assertSameCompanyPosition(tx, companyId, childPositionId, "پست");
  await assertSameCompanyPosition(tx, companyId, parentPositionId, "پست بالادست");
  await assertNoCycle(tx, companyId, childPositionId, parentPositionId);

  await tx.positionRelation.updateMany({
    where: {
      companyId,
      childPositionId,
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
    },
    data: { status: "INACTIVE" },
  });

  const startDate = defaultStartDate();

  return tx.positionRelation.create({
    data: {
      companyId,
      childPositionId,
      parentPositionId,
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate,
    },
    select: {
      id: true,
      parentPositionId: true,
      childPositionId: true,
      relationType: true,
    },
  });
};

export const listActiveManagerialRelations = async (prisma, companyId) => {
  return prisma.positionRelation.findMany({
    where: {
      companyId,
      status: "ACTIVE",
      relationType: "MANAGERIAL",
      isPrimary: true,
    },
    select: {
      id: true,
      parentPositionId: true,
      childPositionId: true,
      parentPosition: { select: { id: true, title: true } },
      childPosition: { select: { id: true, title: true } },
    },
    orderBy: { childPositionId: "asc" },
  });
};