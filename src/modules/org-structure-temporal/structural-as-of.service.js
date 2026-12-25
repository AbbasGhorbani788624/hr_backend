import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  findIntervalOnDate,
  listDepartmentIntervalsOnDate,
  listJobIntervalsOnDate,
  listOrgLevelIntervalsOnDate,
  listPositionIntervalsOnDate,
} from "./structure-intervals.service.js";
import {
  listPositionAuthoritiesOnDate,
  listPositionConditionsOnDate,
  listPositionResponsibilitiesOnDate,
} from "./position-facet-intervals.service.js";

const formatDateField = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : value;

export const resolveDepartmentAsOf = async (
  prisma,
  { companyId, departmentId, asOfDate },
) => {
  const interval = await findIntervalOnDate(prisma, "departmentStructureInterval", {
    companyId,
    entityIdField: "departmentId",
    entityId: departmentId,
    asOfDate,
  });
  if (!interval) {
    return null;
  }
  return {
    id: departmentId,
    companyId,
    name: interval.name,
    parentId: interval.parentId,
    organizationalLevelId: interval.organizationalLevelId,
    managerPositionId: interval.managerPositionId,
    unitRole: interval.unitRole,
    isSalesUnit: interval.isSalesUnit,
    status: interval.status,
    asOfDate: toDateOnly(asOfDate),
    structuralTitle: interval.name,
    validFrom: formatDateField(interval.validFrom),
    validTo: interval.validTo ? formatDateField(interval.validTo) : null,
  };
};

export const resolvePositionAsOf = async (
  prisma,
  { companyId, positionId, asOfDate },
) => {
  const interval = await findIntervalOnDate(prisma, "positionStructureInterval", {
    companyId,
    entityIdField: "positionId",
    entityId: positionId,
    asOfDate,
  });
  if (!interval) {
    return null;
  }
  return {
    id: positionId,
    companyId,
    departmentId: interval.departmentId,
    title: interval.title,
    positionCode: interval.positionCode,
    purpose: interval.purpose,
    description: interval.description,
    positionType: interval.positionType,
    managementLevel: interval.managementLevel,
    capacity: interval.capacity,
    isManagerial: interval.isManagerial,
    status: interval.status,
    asOfDate: toDateOnly(asOfDate),
    structuralTitle: interval.title,
    validFrom: formatDateField(interval.validFrom),
    validTo: interval.validTo ? formatDateField(interval.validTo) : null,
  };
};

export const resolveJobAsOf = async (
  prisma,
  { companyId, jobId, asOfDate },
) => {
  const interval = await findIntervalOnDate(prisma, "jobStructureInterval", {
    companyId,
    entityIdField: "jobId",
    entityId: jobId,
    asOfDate,
  });
  if (!interval) {
    return null;
  }
  return {
    id: jobId,
    companyId,
    title: interval.title,
    code: interval.code,
    jobFamilyId: interval.jobFamilyId,
    jobLevelId: interval.jobLevelId,
    parentJobId: interval.parentJobId,
    status: interval.status,
    asOfDate: toDateOnly(asOfDate),
    structuralTitle: interval.title,
    validFrom: formatDateField(interval.validFrom),
    validTo: interval.validTo ? formatDateField(interval.validTo) : null,
  };
};

const orgLevelTitleById = async (prisma, companyId, asOfDate) => {
  const rows = await listOrgLevelIntervalsOnDate(prisma, { companyId, asOfDate });
  return new Map(rows.map((row) => [row.levelId, row.name]));
};

export const buildDepartmentsAsOfView = async (
  prisma,
  { companyId, asOfDate, statusFilter = "ACTIVE" },
) => {
  const intervals = await listDepartmentIntervalsOnDate(prisma, {
    companyId,
    asOfDate,
    statusFilter,
  });
  const levelNames = await orgLevelTitleById(prisma, companyId, asOfDate);

  return intervals.map((row) => ({
    id: row.departmentId,
    companyId,
    name: row.name,
    parentId: row.parentId,
    organizationalLevelId: row.organizationalLevelId,
    organizationalLevel: row.organizationalLevelId
      ? {
          id: row.organizationalLevelId,
          name: levelNames.get(row.organizationalLevelId) ?? null,
        }
      : null,
    managerPositionId: row.managerPositionId,
    unitRole: row.unitRole,
    isSalesUnit: row.isSalesUnit,
    status: row.status,
    validFrom: formatDateField(row.validFrom),
    validTo: row.validTo ? formatDateField(row.validTo) : null,
  }));
};

export const buildPositionsAsOfView = async (
  prisma,
  { companyId, asOfDate, statusFilter = "ACTIVE" },
) => {
  const intervals = await listPositionIntervalsOnDate(prisma, {
    companyId,
    asOfDate,
    statusFilter,
  });
  const departmentNames = await buildDepartmentsAsOfView(prisma, {
    companyId,
    asOfDate,
    statusFilter: null,
  });
  const deptById = new Map(departmentNames.map((d) => [d.id, d]));

  return Promise.all(
    intervals.map(async (row) => ({
      id: row.positionId,
      companyId,
      title: row.title,
      positionCode: row.positionCode,
      departmentId: row.departmentId,
      department: row.departmentId
        ? {
            id: row.departmentId,
            name: deptById.get(row.departmentId)?.name ?? null,
          }
        : null,
      capacity: row.capacity,
      isManagerial: row.isManagerial,
      status: row.status,
      validFrom: formatDateField(row.validFrom),
      validTo: row.validTo ? formatDateField(row.validTo) : null,
      responsibilitiesOnDate: await listPositionResponsibilitiesOnDate(prisma, {
        companyId,
        positionId: row.positionId,
        asOfDate,
      }),
      authoritiesOnDate: await listPositionAuthoritiesOnDate(prisma, {
        companyId,
        positionId: row.positionId,
        asOfDate,
      }),
      conditionsOnDate: await listPositionConditionsOnDate(prisma, {
        companyId,
        positionId: row.positionId,
        asOfDate,
      }),
    })),
  );
};

export const buildJobsAsOfView = async (
  prisma,
  { companyId, asOfDate, statusFilter = "ACTIVE" },
) => {
  const intervals = await listJobIntervalsOnDate(prisma, {
    companyId,
    asOfDate,
    statusFilter,
  });
  return intervals.map((row) => ({
    id: row.jobId,
    companyId,
    title: row.title,
    code: row.code,
    jobFamilyId: row.jobFamilyId,
    jobLevelId: row.jobLevelId,
    parentJobId: row.parentJobId,
    status: row.status,
    validFrom: formatDateField(row.validFrom),
    validTo: row.validTo ? formatDateField(row.validTo) : null,
  }));
};