import { parseDate } from "../../utils/dates.js";
import { randomUUID } from "node:crypto";
import { assertOrgStructureVersionSnapshotWritable } from "./org-structure-version-lock.util.js";

const parseSnapshotDate = (value) => {
  if (value == null || value === "") {
    return null;
  }
  return parseDate(value);
};

export const appendOrgStructureSnapshotPartial = async (
  tx,
  { companyId, versionId, payload },
) => {
  const {
    orgLevels,
    departments,
    positions,
    positionRelations,
    jobFamilies,
    jobLevels,
    jobs,
    positionJobLinks,
    employeePositionAssignments = [],
    employeeJobAssignments = [],
  } = payload;

  if (orgLevels.length > 0) {
    await tx.orgStructureVersionOrgLevel.createMany({
      data: orgLevels.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: row.entityId,
        name: row.name,
        code: row.code,
        rank: row.rank,
        description: row.description,
        isActive: row.isActive,
      })),
    });
  }

  if (departments.length > 0) {
    await tx.orgStructureVersionDepartment.createMany({
      data: departments.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: row.entityId,
        parentEntityId: row.parentEntityId,
        name: row.name,
        code: row.code,
        description: row.description,
        mission: row.mission,
        process: row.process,
        supplementaryDescription: row.supplementaryDescription,
        organizationalLevelEntityId: row.organizationalLevelEntityId,
        orgLevelName: row.orgLevelName,
        orgLevelCode: row.orgLevelCode,
        orgLevelRank: row.orgLevelRank,
        managerPositionEntityId: row.managerPositionEntityId,
        unitRole: row.unitRole,
        isSalesUnit: row.isSalesUnit,
        status: row.status,
      })),
    });
  }

  if (positions.length > 0) {
    await tx.orgStructureVersionPosition.createMany({
      data: positions.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: row.entityId,
        departmentEntityId: row.departmentEntityId,
        departmentName: row.departmentName,
        title: row.title,
        positionCode: row.positionCode,
        purpose: row.purpose,
        description: row.description,
        positionType: row.positionType,
        managementLevel: row.managementLevel,
        capacity: row.capacity,
        isManagerial: row.isManagerial,
        status: row.status,
        responsibilities: row.responsibilities ?? [],
        authorities: row.authorities ?? [],
        conditions: row.conditions ?? [],
      })),
    });
  }

  if (positionRelations.length > 0) {
    await tx.orgStructureVersionPositionRelation.createMany({
      data: positionRelations.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: row.entityId,
        parentPositionEntityId: row.parentPositionEntityId,
        childPositionEntityId: row.childPositionEntityId,
        parentPositionTitle: row.parentPositionTitle,
        childPositionTitle: row.childPositionTitle,
        relationType: row.relationType,
        isPrimary: row.isPrimary,
        startDate: parseSnapshotDate(row.startDate),
        endDate: parseSnapshotDate(row.endDate),
        status: row.status,
      })),
    });
  }

  if (jobFamilies.length > 0) {
    await tx.orgStructureVersionJobFamily.createMany({
      data: jobFamilies.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: row.entityId,
        parentEntityId: row.parentEntityId,
        name: row.name,
        code: row.code,
        description: row.description,
        status: row.status,
      })),
    });
  }

  if (jobLevels.length > 0) {
    await tx.orgStructureVersionJobLevel.createMany({
      data: jobLevels.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: row.entityId,
        name: row.name,
        code: row.code,
        rank: row.rank,
        description: row.description,
      })),
    });
  }

  if (jobs.length > 0) {
    await tx.orgStructureVersionJob.createMany({
      data: jobs.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        entityId: row.entityId,
        jobFamilyEntityId: row.jobFamilyEntityId,
        jobFamilyName: row.jobFamilyName,
        jobLevelEntityId: row.jobLevelEntityId,
        jobLevelName: row.jobLevelName,
        parentJobEntityId: row.parentJobEntityId,
        title: row.title,
        code: row.code,
        purpose: row.purpose,
        supplementaryDescription: row.supplementaryDescription,
        qualificationConditions: row.qualificationConditions,
        status: row.status,
      })),
    });
  }

  if (positionJobLinks.length > 0) {
    await tx.orgStructureVersionPositionJobLink.createMany({
      data: positionJobLinks.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        positionEntityId: row.positionEntityId,
        jobEntityId: row.jobEntityId,
        positionTitle: row.positionTitle,
        jobTitle: row.jobTitle,
        validFrom: parseSnapshotDate(row.validFrom),
        validTo: parseSnapshotDate(row.validTo),
        employeeCountAtCapture: row.employeeCountAtCapture ?? 0,
      })),
    });
  }

  if (employeePositionAssignments.length > 0) {
    await tx.orgStructureVersionEmployeePositionAssignment.createMany({
      data: employeePositionAssignments.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        employeeId: row.employeeId,
        employeeDisplayName: row.employeeDisplayName,
        employeeCode: row.employeeCode ?? null,
        positionEntityId: row.positionEntityId,
        workDepartmentEntityId: row.workDepartmentEntityId ?? null,
        assignmentType: row.assignmentType ?? "PRIMARY",
        isPrimary: row.isPrimary === true,
        startDate: parseSnapshotDate(row.startDate),
        endDate: parseSnapshotDate(row.endDate),
        status: row.status ?? "ACTIVE",
        sourceLiveAssignmentId: row.sourceLiveAssignmentId ?? null,
        provenance: row.provenance ?? "DRAFT_CREATE",
      })),
    });
  }

  if (employeeJobAssignments.length > 0) {
    await tx.orgStructureVersionEmployeeJobAssignment.createMany({
      data: employeeJobAssignments.map((row) => ({
        id: randomUUID(),
        versionId,
        companyId,
        employeeId: row.employeeId,
        employeeDisplayName: row.employeeDisplayName,
        employeeCode: row.employeeCode ?? null,
        jobEntityId: row.jobEntityId,
        isPrimary: row.isPrimary === true,
        startDate: parseSnapshotDate(row.startDate),
        endDate: parseSnapshotDate(row.endDate),
        status: row.status ?? "ACTIVE",
        sourceLiveAssignmentId: row.sourceLiveAssignmentId ?? null,
        provenance: row.provenance ?? "DRAFT_CREATE",
      })),
    });
  }
};

export const persistOrgStructureSnapshot = async (
  tx,
  { companyId, versionId, payload, versionStatus = "PROPOSED" },
) => {
  assertOrgStructureVersionSnapshotWritable(versionStatus);
  await appendOrgStructureSnapshotPartial(tx, { companyId, versionId, payload });
};