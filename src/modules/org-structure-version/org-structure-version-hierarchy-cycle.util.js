/**
 * چرخه در گراف parentEntityId → entityId (واحد، خانواده شغلی، شغل، …).
 */
export const detectEntityHierarchyCycle = (nodes) => {
  const byId = new Map(nodes.map((row) => [row.entityId, row.parentEntityId]));
  const visiting = new Set();
  const done = new Set();

  const visit = (id) => {
    if (done.has(id)) {
      return false;
    }
    if (visiting.has(id)) {
      return true;
    }
    visiting.add(id);
    const parent = byId.get(id);
    if (parent && byId.has(parent) && visit(parent)) {
      return true;
    }
    visiting.delete(id);
    done.add(id);
    return false;
  };

  for (const id of byId.keys()) {
    if (visit(id)) {
      return true;
    }
  }
  return false;
};

/** @deprecated alias — همان الگوریتم برای سلسله‌مراتب واحد */
export const detectDepartmentCycle = (departments) => detectEntityHierarchyCycle(departments);