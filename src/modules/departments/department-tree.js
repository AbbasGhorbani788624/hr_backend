/**
 * Department hierarchy helpers (same company, ACTIVE rows).
 */

export const collectDepartmentSubtreeIds = async (prisma, companyId, rootDepartmentId) => {
  const result = new Set();
  if (!rootDepartmentId) {
    return result;
  }

  const rows = await prisma.department.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { id: true, parentId: true },
  });

  const childrenByParent = new Map();
  for (const row of rows) {
    const parentKey = row.parentId ?? "__root__";
    const bucket = childrenByParent.get(parentKey) ?? [];
    bucket.push(row.id);
    childrenByParent.set(parentKey, bucket);
  }

  const queue = [rootDepartmentId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (result.has(current)) {
      continue;
    }
    result.add(current);
    const children = childrenByParent.get(current) ?? [];
    for (const childId of children) {
      queue.push(childId);
    }
  }

  return result;
};

export const isDepartmentInSubtree = async (
  prisma,
  companyId,
  rootDepartmentId,
  candidateDepartmentId,
) => {
  if (!rootDepartmentId || !candidateDepartmentId) {
    return false;
  }
  if (rootDepartmentId === candidateDepartmentId) {
    return true;
  }
  const subtree = await collectDepartmentSubtreeIds(prisma, companyId, rootDepartmentId);
  return subtree.has(candidateDepartmentId);
};