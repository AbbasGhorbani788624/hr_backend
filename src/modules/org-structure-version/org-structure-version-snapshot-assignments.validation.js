import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { importIssue } from "./org-structure-version-import.util.js";

export const isPrimaryActivePositionOnDate = (row, asOf) => {
  if (!row.isPrimary) {
    return false;
  }
  if (row.status !== "ACTIVE") {
    return false;
  }
  const asOfD = toDateOnly(asOf);
  if (toDateOnly(row.startDate) > asOfD) {
    return false;
  }
  if (row.endDate && toDateOnly(row.endDate) <= asOfD) {
    return false;
  }
  return true;
};

export const isPrimaryActiveJobOnDate = (row, asOf) => {
  if (!row.isPrimary) {
    return false;
  }
  if (row.status !== "ACTIVE") {
    return false;
  }
  const asOfD = toDateOnly(asOf);
  if (toDateOnly(row.startDate) > asOfD) {
    return false;
  }
  if (row.endDate && toDateOnly(row.endDate) <= asOfD) {
    return false;
  }
  return true;
};

export const validateSnapshotPositionCapacity = (
  content,
  { asOfDate },
  { critical, push = (arr, item) => arr.push(item) },
) => {
  const asOf = toDateOnly(asOfDate ?? content.captureAsOfDate);
  const capacityByPosition = new Map(
    (content.positions ?? []).map((row) => [row.entityId, row.capacity ?? 0]),
  );
  const titleByPosition = new Map(
    (content.positions ?? []).map((row) => [row.entityId, row.title]),
  );

  const primaryCount = new Map();
  for (const row of content.employeePositionAssignments ?? []) {
    if (!isPrimaryActivePositionOnDate(row, asOf)) {
      continue;
    }
    primaryCount.set(
      row.positionEntityId,
      (primaryCount.get(row.positionEntityId) ?? 0) + 1,
    );
  }

  for (const [positionEntityId, assigned] of primaryCount) {
    const capacity = capacityByPosition.get(positionEntityId);
    if (capacity == null) {
      push(critical, {
        kind: "SNAPSHOT_ASSIGNMENT_UNKNOWN_POSITION",
        severity: "critical",
        positionTitle: positionEntityId,
        message: `انتساب PRIMARY به پست نامعتبر در Snapshot (${positionEntityId}).`,
      });
      continue;
    }
    if (assigned > capacity) {
      push(critical, {
        kind: "SNAPSHOT_POSITION_CAPACITY_EXCEEDED",
        severity: "critical",
        positionTitle: titleByPosition.get(positionEntityId) ?? positionEntityId,
        capacity,
        activeAssignments: assigned,
        message: `پست «${titleByPosition.get(positionEntityId) ?? positionEntityId}»: ${assigned} انتساب PRIMARY فعال بیش از ظرفیت Snapshot (${capacity}).`,
      });
    }
  }
};

export const validateDepartmentManagerPositionEntities = (
  content,
  { availablePositionIds },
  issues,
) => {
  const posSet =
    availablePositionIds instanceof Set
      ? availablePositionIds
      : new Set(availablePositionIds ?? []);

  for (const dept of content.departments ?? []) {
    const managerId = dept.managerPositionEntityId;
    if (managerId == null) {
      continue;
    }
    if (!posSet.has(managerId)) {
      issues.push(
        importIssue(
          "BLOCKING",
          "DRAFT_DEPARTMENT_MANAGER_POSITION_MISSING",
          `واحد «${dept.name}» به پست مدیر (${managerId}) اشاره می‌کند که در Snapshot موجود نیست.`,
          { departmentEntityId: dept.entityId, managerPositionEntityId: managerId },
        ),
      );
    }
  }
};

export const validateImportManagerPositions = (
  content,
  departmentEntityIds,
  availablePositionIds,
) => {
  const issues = [];
  const deptSet = new Set(departmentEntityIds);
  const posSet =
    availablePositionIds instanceof Set
      ? availablePositionIds
      : new Set(availablePositionIds);

  for (const dept of content.departments ?? []) {
    if (!deptSet.has(dept.entityId)) {
      continue;
    }
    if (dept.managerPositionEntityId && !posSet.has(dept.managerPositionEntityId)) {
      issues.push(
        importIssue(
          "BLOCKING",
          "IMPORT_DEPARTMENT_MANAGER_POSITION_MISSING",
          `واحد «${dept.name}» پست مدیر انتخاب‌شده دارد؛ آن پست را Import کنید یا managerPositionEntityId را خالی کنید.`,
          {
            departmentEntityId: dept.entityId,
            managerPositionEntityId: dept.managerPositionEntityId,
          },
        ),
      );
    }
  }
  return issues;
};

export const validateImportPositionCapacityAfterAssignments = (
  content,
  targetSets,
  incomingPositionAssignments,
  { asOfDate },
) => {
  const asOf = toDateOnly(asOfDate ?? content.captureAsOfDate);
  const issues = [];
  const capacityByPosition = new Map(
    (content.positions ?? []).map((row) => [row.entityId, row.capacity ?? 0]),
  );
  const titleByPosition = new Map(
    (content.positions ?? []).map((row) => [row.entityId, row.title]),
  );

  const primaryCount = new Map();
  for (const row of targetSets.existingPositionAssignments ?? []) {
    if (!isPrimaryActivePositionOnDate(row, asOf)) {
      continue;
    }
    primaryCount.set(
      row.positionEntityId,
      (primaryCount.get(row.positionEntityId) ?? 0) + 1,
    );
  }

  for (const row of incomingPositionAssignments) {
    if (!isPrimaryActivePositionOnDate(row, asOf)) {
      continue;
    }
    primaryCount.set(
      row.positionEntityId,
      (primaryCount.get(row.positionEntityId) ?? 0) + 1,
    );
  }

  for (const [positionEntityId, count] of primaryCount) {
    const capacity = capacityByPosition.get(positionEntityId);
    if (capacity == null) {
      continue;
    }
    if (count > capacity) {
      issues.push(
        importIssue(
          "BLOCKING",
          "IMPORT_POSITION_CAPACITY_EXCEEDED",
          `پس از Import، پست «${titleByPosition.get(positionEntityId) ?? positionEntityId}» ${count} انتساب PRIMARY فعال دارد؛ ظرفیت ${capacity} است.`,
          { positionEntityId, capacity, activeAssignments: count },
        ),
      );
    }
  }

  return issues;
};