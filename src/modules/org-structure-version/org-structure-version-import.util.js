import { createError } from "../../errors/error.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

export const IMPORT_SOURCE_KIND = {
  LIVE: "LIVE",
  VERSION: "VERSION",
};

export const importIssue = (level, code, message, meta = {}) => ({
  level,
  code,
  message,
  ...meta,
});

export const expandDepartmentEntityIdsWithAncestors = (departments, selectedIds) => {
  const byId = new Map(departments.map((row) => [row.entityId, row]));
  const expanded = new Set(selectedIds);
  for (const id of selectedIds) {
    let current = byId.get(id);
    while (current?.parentEntityId) {
      if (expanded.has(current.parentEntityId)) {
        break;
      }
      expanded.add(current.parentEntityId);
      current = byId.get(current.parentEntityId);
    }
  }
  return [...expanded];
};

export const expandJobDependencyEntityIds = (jobs, jobFamilies, jobLevels, selectedJobIds) => {
  const jobById = new Map(jobs.map((row) => [row.entityId, row]));
  const familyIds = new Set();
  const levelIds = new Set();
  const jobIds = new Set(selectedJobIds);

  for (const jobId of selectedJobIds) {
    const job = jobById.get(jobId);
    if (!job) {
      continue;
    }
    if (job.jobFamilyEntityId) {
      familyIds.add(job.jobFamilyEntityId);
    }
    if (job.jobLevelEntityId) {
      levelIds.add(job.jobLevelEntityId);
    }
    if (job.parentJobEntityId) {
      jobIds.add(job.parentJobEntityId);
    }
  }

  const expandFamilies = (seed) => {
    const famById = new Map(jobFamilies.map((row) => [row.entityId, row]));
    const out = new Set(seed);
    for (const id of seed) {
      let current = famById.get(id);
      while (current?.parentEntityId) {
        out.add(current.parentEntityId);
        current = famById.get(current.parentEntityId);
      }
    }
    return [...out];
  };

  return {
    jobEntityIds: [...jobIds],
    jobFamilyEntityIds: expandFamilies(familyIds),
    jobLevelEntityIds: [...levelIds],
  };
};

export const collectPositionRelationEntityIdsForPositions = (
  positionRelations,
  positionEntityIds,
  existingPositionIds,
) => {
  const selected = new Set(positionEntityIds);
  const available = new Set([...selected, ...existingPositionIds]);
  const relationIds = [];
  for (const rel of positionRelations) {
    if (
      selected.has(rel.childPositionEntityId) &&
      available.has(rel.parentPositionEntityId) &&
      available.has(rel.childPositionEntityId)
    ) {
      relationIds.push(rel.entityId);
    }
  }
  return relationIds;
};

export const orgLevelIdsRequiredByDepartments = (departments, departmentEntityIds) => {
  const deptById = new Map(departments.map((row) => [row.entityId, row]));
  const levelIds = new Set();
  for (const deptId of departmentEntityIds) {
    const dept = deptById.get(deptId);
    if (dept?.organizationalLevelEntityId) {
      levelIds.add(dept.organizationalLevelEntityId);
    }
  }
  return [...levelIds];
};

export const assertImportSourceParams = ({ source, sourceVersionId }) => {
  if (source === IMPORT_SOURCE_KIND.VERSION && !sourceVersionId) {
    throw createError(
      "برای Import از نسخه، شناسه نسخه مبنا الزامی است",
      400,
      "IMPORT_SOURCE_VERSION_ID_REQUIRED",
    );
  }
  if (source === IMPORT_SOURCE_KIND.LIVE && sourceVersionId) {
    throw createError(
      "شناسه نسخه مبنا برای Import از Live مجاز نیست",
      400,
      "IMPORT_SOURCE_VERSION_ID_NOT_ALLOWED",
    );
  }
};

export const assignmentRowKey = (row) =>
  `${row.employeeId}\0${row.positionEntityId ?? row.jobEntityId}\0${toDateOnly(row.startDate)}`;

export const positionAssignmentDedupeKey = (row) =>
  `${row.employeeId}\0${row.positionEntityId}\0${toDateOnly(row.startDate)}`;

export const jobAssignmentDedupeKey = (row) =>
  `${row.employeeId}\0${row.jobEntityId}\0${toDateOnly(row.startDate)}`;