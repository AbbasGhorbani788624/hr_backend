const todayUtc = () => new Date().toISOString().slice(0, 10);

const relationActiveOn = (relation, asOfDate) => {
  const asOf = asOfDate ?? todayUtc();
  const start = relation.startDate instanceof Date
    ? relation.startDate.toISOString().slice(0, 10)
    : String(relation.startDate).slice(0, 10);
  if (start > asOf) {
    return false;
  }
  if (!relation.endDate) {
    return true;
  }
  const end = relation.endDate instanceof Date
    ? relation.endDate.toISOString().slice(0, 10)
    : String(relation.endDate).slice(0, 10);
  return end >= asOf;
};

/**
 * Transitive child position ids under anchor via ACTIVE MANAGERIAL relations (§15.3 SUBORDINATES).
 */
export const collectSubordinatePositionIds = async (
  tx,
  companyId,
  anchorPositionId,
  { asOfDate = null, maxDepth = 64 } = {},
) => {
  const visited = new Set();
  const result = new Set();
  let frontier = [anchorPositionId];

  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth += 1) {
    const relations = await tx.positionRelation.findMany({
      where: {
        companyId,
        parentPositionId: { in: frontier },
        relationType: "MANAGERIAL",
        status: "ACTIVE",
      },
      select: {
        parentPositionId: true,
        childPositionId: true,
        startDate: true,
        endDate: true,
      },
    });

    const nextFrontier = [];
    for (const relation of relations) {
      if (!relationActiveOn(relation, asOfDate)) {
        continue;
      }
      const childId = relation.childPositionId;
      if (visited.has(childId)) {
        continue;
      }
      visited.add(childId);
      result.add(childId);
      nextFrontier.push(childId);
    }
    frontier = nextFrontier;
  }

  return result;
};

export const isPositionInSubordinateSubtree = async (
  tx,
  companyId,
  anchorPositionId,
  targetPositionId,
  options = {},
) => {
  if (!anchorPositionId || !targetPositionId) {
    return false;
  }
  if (anchorPositionId === targetPositionId) {
    return false;
  }
  const subordinates = await collectSubordinatePositionIds(
    tx,
    companyId,
    anchorPositionId,
    options,
  );
  return subordinates.has(targetPositionId);
};

export const hasSubordinatesScopeForPosition = async (
  tx,
  userId,
  companyId,
  targetPositionId,
  options = {},
) => {
  if (!targetPositionId) {
    return false;
  }

  const scopes = await tx.userPositionScope.findMany({
    where: {
      userId,
      companyId,
      scopeType: "SUBORDINATES",
    },
    select: { positionId: true },
  });

  for (const scope of scopes) {
    const allowed = await isPositionInSubordinateSubtree(
      tx,
      companyId,
      scope.positionId,
      targetPositionId,
      options,
    );
    if (allowed) {
      return true;
    }
  }

  return false;
};