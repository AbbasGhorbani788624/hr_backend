/** @typedef {{ id: string, relationship?: string | null, orgSnapshot?: unknown, createdAt?: Date | string }} AssignmentForPrimaryPick */

const assignmentSourceFromSnapshot = (orgSnapshot) => {
  if (!orgSnapshot || typeof orgSnapshot !== "object") {
    return null;
  }
  const source = /** @type {{ assignmentSource?: string }} */ (orgSnapshot).assignmentSource;
  return typeof source === "string" ? source : null;
};

const primaryPickRank = (assignment) => {
  const relationship = assignment.relationship ?? null;
  const source = assignmentSourceFromSnapshot(assignment.orgSnapshot);
  if (relationship === "TOP_DOWN" && source === "UNIT_DELEGATED") {
    return 0;
  }
  if (relationship === "TOP_DOWN") {
    return 1;
  }
  return 2;
};

/**
 * UNIT_DELEGATED TOP_DOWN wins over line-manager TOP_DOWN for goal workflow ownership.
 * @param {AssignmentForPrimaryPick[]} assignments
 * @returns {string | null}
 */
export const pickPrimaryGoalAssignmentId = (assignments) => {
  if (!Array.isArray(assignments) || assignments.length === 0) {
    return null;
  }
  const sorted = [...assignments].sort((left, right) => {
    const rankDiff = primaryPickRank(left) - primaryPickRank(right);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    const leftTime = new Date(left.createdAt ?? 0).getTime();
    const rightTime = new Date(right.createdAt ?? 0).getTime();
    return leftTime - rightTime;
  });
  return sorted[0]?.id ?? null;
};

export const UNIT_DELEGATED_ASSIGNMENT_SOURCE = "UNIT_DELEGATED";