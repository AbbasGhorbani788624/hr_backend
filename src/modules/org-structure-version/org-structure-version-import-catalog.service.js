import { assertOrgStructureVersionCreate } from "./org-structure-version.authorization.js";
import { loadImportSourceContent } from "./org-structure-version-import-source.service.js";
import { IMPORT_SOURCE_KIND } from "./org-structure-version-import.util.js";

const mapDepartment = (row) => ({
  entityId: row.entityId,
  name: row.name,
  code: row.code ?? null,
  parentEntityId: row.parentEntityId ?? null,
  status: row.status,
});

const mapJob = (row) => ({
  entityId: row.entityId,
  title: row.title,
  code: row.code ?? null,
  jobFamilyEntityId: row.jobFamilyEntityId ?? null,
  jobLevelEntityId: row.jobLevelEntityId ?? null,
  parentJobEntityId: row.parentJobEntityId ?? null,
  status: row.status,
});

const mapPosition = (row) => ({
  entityId: row.entityId,
  title: row.title,
  positionCode: row.positionCode,
  departmentEntityId: row.departmentEntityId ?? null,
  status: row.status,
});

const mapPositionAssignment = (row, source) => ({
  id: source === IMPORT_SOURCE_KIND.VERSION ? row.id : row.sourceLiveAssignmentId ?? row.id,
  employeeId: row.employeeId,
  employeeDisplayName: row.employeeDisplayName,
  employeeCode: row.employeeCode ?? null,
  positionEntityId: row.positionEntityId,
  workDepartmentEntityId: row.workDepartmentEntityId ?? null,
  startDate: row.startDate,
  endDate: row.endDate ?? null,
  status: row.status,
  isPrimary: row.isPrimary,
});

const mapJobAssignment = (row, source) => ({
  id: source === IMPORT_SOURCE_KIND.VERSION ? row.id : row.sourceLiveAssignmentId ?? row.id,
  employeeId: row.employeeId,
  employeeDisplayName: row.employeeDisplayName,
  employeeCode: row.employeeCode ?? null,
  jobEntityId: row.jobEntityId,
  startDate: row.startDate,
  endDate: row.endDate ?? null,
  status: row.status,
  isPrimary: row.isPrimary,
});

export const getOrgStructureImportCatalog = async (
  prisma,
  {
    companyId,
    versionId,
    actorUserId,
    source,
    sourceVersionId,
    captureAsOfDate,
  },
) => {
  await assertOrgStructureVersionCreate(prisma, actorUserId, companyId);

  const loaded = await loadImportSourceContent(prisma, {
    companyId,
    source,
    sourceVersionId,
    captureAsOfDate,
  });
  const { content } = loaded;
  const deptById = new Map(content.departments.map((row) => [row.entityId, row]));

  const departments = content.departments.map((row) => ({
    ...mapDepartment(row),
    dependencies: {
      parentEntityId: row.parentEntityId ?? null,
      parentExistsInSource: row.parentEntityId
        ? deptById.has(row.parentEntityId)
        : true,
    },
  }));

  const positions = content.positions.map((row) => ({
    ...mapPosition(row),
    dependencies: {
      departmentEntityId: row.departmentEntityId ?? null,
      departmentRequired: row.departmentEntityId != null,
      departmentExistsInSource: row.departmentEntityId
        ? deptById.has(row.departmentEntityId)
        : true,
    },
  }));

  const employeePositionAssignments = (content.employeePositionAssignments ?? []).map(
    (row) => ({
      ...mapPositionAssignment(row, loaded.sourceKind),
      dependencies: {
        positionEntityId: row.positionEntityId,
        positionExistsInSource: content.positions.some(
          (p) => p.entityId === row.positionEntityId,
        ),
      },
    }),
  );

  const employeeJobAssignments = (content.employeeJobAssignments ?? []).map((row) => ({
    ...mapJobAssignment(row, loaded.sourceKind),
    dependencies: {
      jobEntityId: row.jobEntityId,
      jobExistsInSource: content.jobs.some((j) => j.entityId === row.jobEntityId),
    },
  }));

  return {
    source: loaded.sourceKind,
    sourceVersionId: loaded.sourceVersionId,
    captureAsOfDate: loaded.captureAsOfDate,
    counts: {
      departments: departments.length,
      jobs: content.jobs.length,
      positions: positions.length,
      employeePositionAssignments: employeePositionAssignments.length,
      employeeJobAssignments: employeeJobAssignments.length,
      positionRelations: content.positionRelations?.length ?? 0,
    },
    departments,
    jobFamilies: content.jobFamilies ?? [],
    jobLevels: content.jobLevels ?? [],
    jobs: content.jobs.map(mapJob),
    positions,
    employeePositionAssignments,
    employeeJobAssignments,
  };
};