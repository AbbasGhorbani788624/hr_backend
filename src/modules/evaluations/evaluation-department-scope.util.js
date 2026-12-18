export const getActiveDepartmentSubtreeIds = async (
  prisma,
  companyId,
  rootDepartmentIds,
) => {
  const rows = await prisma.department.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { id: true, parentId: true },
  });
  const activeDepartmentIds = new Set(rows.map((row) => row.id));
  const childrenByParent = new Map();
  for (const row of rows) {
    const children = childrenByParent.get(row.parentId) ?? [];
    children.push(row.id);
    childrenByParent.set(row.parentId, children);
  }

  const result = new Set();
  const queue = [...rootDepartmentIds];
  for (let index = 0; index < queue.length; index += 1) {
    const currentId = queue[index];
    if (result.has(currentId) || !activeDepartmentIds.has(currentId)) {
      continue;
    }
    result.add(currentId);
    queue.push(...(childrenByParent.get(currentId) ?? []));
  }
  return [...result];
};