/**
 * Effective work department for an assignment (BUSINESS_RULES §4).
 * Null column → position's department at resolve time; explicit id → that unit.
 */
export const resolveWorkDepartmentId = (assignment, position) =>
  assignment.workDepartmentId ?? position?.departmentId ?? null;