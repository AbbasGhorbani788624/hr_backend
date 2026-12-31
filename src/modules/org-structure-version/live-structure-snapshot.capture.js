import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  buildDepartmentsAsOfView,
  buildJobsAsOfView,
  buildPositionsAsOfView,
} from "../org-structure-temporal/structural-as-of.service.js";
import {
  listOrgStructureSnapshotPositionRelations,
  mapLivePositionRelationToSnapshotRow,
} from "./org-structure-position-relation-snapshot.util.js";
import { listDerivedPositionJobLinks } from "../org-structure/position-job-derived-links.service.js";
import {
  listStructuralPositionJobLinksOnDate,
  mergeStructuralAndDerivedPositionJobLinks,
} from "../position-job-requirements/position-job-requirement-query.service.js";
import {
  listCompanyPositionFacetsOnDate,
  mapFacetIntervalsForSnapshot,
} from "../org-structure-temporal/position-facet-intervals.service.js";
import { captureLiveEmployeeAssignmentsSnapshot } from "./live-assignment-snapshot.capture.js";

const mapDate = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

/** اگر بازهٔ زمانی خالی است، از ردیف‌های عملیاتی جداول اصلی بخوان (سازگاری با دادهٔ قدیمی). */
const loadDepartmentsFromLiveTableIfEmpty = async (prisma, companyId, intervalViews) => {
  if (intervalViews.length > 0) {
    return intervalViews;
  }
  const rows = await prisma.department.findMany({
    where: { companyId },
    select: {
      id: true,
      name: true,
      parentId: true,
      organizationalLevelId: true,
      managerPositionId: true,
      unitRole: true,
      isSalesUnit: true,
      status: true,
      organizationalLevel: { select: { id: true, name: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    companyId,
    name: row.name,
    parentId: row.parentId,
    organizationalLevelId: row.organizationalLevelId,
    organizationalLevel: row.organizationalLevel,
    managerPositionId: row.managerPositionId,
    unitRole: row.unitRole,
    isSalesUnit: row.isSalesUnit,
    status: row.status,
    validFrom: null,
    validTo: null,
  }));
};

const loadPositionsFromLiveTableIfEmpty = async (prisma, companyId, intervalViews) => {
  if (intervalViews.length > 0) {
    return intervalViews;
  }
  const rows = await prisma.position.findMany({
    where: { companyId },
    select: {
      id: true,
      title: true,
      positionCode: true,
      departmentId: true,
      capacity: true,
      isManagerial: true,
      status: true,
      purpose: true,
      description: true,
      positionType: true,
      managementLevel: true,
      department: { select: { id: true, name: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    companyId,
    title: row.title,
    positionCode: row.positionCode,
    departmentId: row.departmentId,
    department: row.department,
    capacity: row.capacity,
    isManagerial: row.isManagerial,
    status: row.status,
    purpose: row.purpose,
    description: row.description,
    positionType: row.positionType,
    managementLevel: row.managementLevel,
    validFrom: null,
    validTo: null,
    responsibilitiesOnDate: [],
    authoritiesOnDate: [],
    conditionsOnDate: [],
  }));
};

const loadJobsFromLiveTableIfEmpty = async (prisma, companyId, intervalViews) => {
  if (intervalViews.length > 0) {
    return intervalViews;
  }
  const rows = await prisma.job.findMany({
    where: { companyId },
    select: {
      id: true,
      title: true,
      code: true,
      jobFamilyId: true,
      jobLevelId: true,
      parentJobId: true,
      status: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    companyId,
    title: row.title,
    code: row.code,
    jobFamilyId: row.jobFamilyId,
    jobLevelId: row.jobLevelId,
    parentJobId: row.parentJobId,
    status: row.status,
    validFrom: null,
    validTo: null,
  }));
};

/**
 * Payload مستقل برای ذخیره در جداول Snapshot — بدون وابستگی به خواندن بعدی از جداول زنده.
 */
export const captureLiveOrgStructureSnapshot = async (
  prisma,
  { companyId, asOfDate = new Date() },
) => {
  const captureAsOfDate = toDateOnly(asOfDate);

  const [departmentViews, positionViews, jobViews, relations, derivedLinks, structuralLinks] =
    await Promise.all([
      buildDepartmentsAsOfView(prisma, {
        companyId,
        asOfDate: captureAsOfDate,
        statusFilter: null,
      }),
      buildPositionsAsOfView(prisma, {
        companyId,
        asOfDate: captureAsOfDate,
        statusFilter: null,
      }),
      buildJobsAsOfView(prisma, {
        companyId,
        asOfDate: captureAsOfDate,
        statusFilter: null,
      }),
      listOrgStructureSnapshotPositionRelations(prisma, companyId, {
        asOfDate: captureAsOfDate,
        includeHistory: false,
      }),
      listDerivedPositionJobLinks(prisma, {
        companyId,
        asOfDate: captureAsOfDate,
      }),
      listStructuralPositionJobLinksOnDate(prisma, {
        companyId,
        asOfDate: captureAsOfDate,
      }),
    ]);

  const resolvedDepartmentViews = await loadDepartmentsFromLiveTableIfEmpty(
    prisma,
    companyId,
    departmentViews,
  );
  const resolvedPositionViews = await loadPositionsFromLiveTableIfEmpty(
    prisma,
    companyId,
    positionViews,
  );
  const resolvedJobViews = await loadJobsFromLiveTableIfEmpty(
    prisma,
    companyId,
    jobViews,
  );

  const mergedPositionJobLinks = mergeStructuralAndDerivedPositionJobLinks(
    structuralLinks,
    derivedLinks,
  );

  const departmentIds = resolvedDepartmentViews.map((row) => row.id);
  const positionIds = resolvedPositionViews.map((row) => row.id);
  const jobIds = resolvedJobViews.map((row) => row.id);

  const [liveDepartments, liveJobs, orgLevels, jobFamilies, jobLevels, facetsOnDate] =
    await Promise.all([
      departmentIds.length > 0
        ? prisma.department.findMany({
            where: { companyId, id: { in: departmentIds } },
            select: {
              id: true,
              code: true,
              description: true,
              mission: true,
              process: true,
              supplementaryDescription: true,
            },
          })
        : [],
      jobIds.length > 0
        ? prisma.job.findMany({
            where: { companyId, id: { in: jobIds } },
            select: {
              id: true,
              purpose: true,
              supplementaryDescription: true,
              qualificationConditions: true,
              parentJobId: true,
              jobFamilyId: true,
              jobLevelId: true,
            },
          })
        : [],
      prisma.departmentOrganizationalLevel.findMany({
        where: { companyId },
        select: {
          id: true,
          name: true,
          code: true,
          rank: true,
          description: true,
          isActive: true,
        },
      }),
      prisma.jobFamily.findMany({
        where: { companyId },
        select: {
          id: true,
          parentId: true,
          name: true,
          code: true,
          description: true,
          status: true,
        },
      }),
      prisma.jobLevel.findMany({
        where: { companyId },
        select: {
          id: true,
          name: true,
          code: true,
          rank: true,
          description: true,
        },
      }),
      listCompanyPositionFacetsOnDate(prisma, {
        companyId,
        asOfDate: captureAsOfDate,
        positionIds,
        statusFilter: "ACTIVE",
      }),
    ]);

  const { responsibilitiesByPosition, authoritiesByPosition, conditionsByPosition } =
    facetsOnDate;

  const orgLevelById = new Map(orgLevels.map((row) => [row.id, row]));
  const liveDeptById = new Map(liveDepartments.map((row) => [row.id, row]));
  const liveJobById = new Map(liveJobs.map((row) => [row.id, row]));
  const jobFamilyById = new Map(jobFamilies.map((row) => [row.id, row]));
  const jobLevelById = new Map(jobLevels.map((row) => [row.id, row]));

  const positionTitleById = new Map(resolvedPositionViews.map((row) => [row.id, row.title]));
  const jobTitleById = new Map(resolvedJobViews.map((row) => [row.id, row.title]));

  return {
    captureAsOfDate,
    orgLevels: orgLevels.map((row) => ({
      entityId: row.id,
      name: row.name,
      code: row.code,
      rank: row.rank,
      description: row.description,
      isActive: row.isActive,
    })),
    departments: resolvedDepartmentViews.map((row) => {
      const live = liveDeptById.get(row.id) ?? {};
      return {
        entityId: row.id,
        parentEntityId: row.parentId,
        name: row.name,
        code: live.code ?? null,
        description: live.description ?? null,
        mission: live.mission ?? null,
        process: live.process ?? null,
        supplementaryDescription: live.supplementaryDescription ?? null,
        organizationalLevelEntityId: row.organizationalLevelId,
        orgLevelName: row.organizationalLevel?.name ?? null,
        orgLevelCode: row.organizationalLevelId
          ? orgLevelById.get(row.organizationalLevelId)?.code ?? null
          : null,
        orgLevelRank: row.organizationalLevelId
          ? orgLevelById.get(row.organizationalLevelId)?.rank ?? null
          : null,
        managerPositionEntityId: row.managerPositionId,
        unitRole: row.unitRole,
        isSalesUnit: row.isSalesUnit,
        status: row.status,
      };
    }),
    positions: resolvedPositionViews.map((row) => ({
      entityId: row.id,
      departmentEntityId: row.departmentId,
      departmentName: row.department?.name ?? null,
      title: row.title,
      positionCode: row.positionCode,
      purpose: row.purpose ?? null,
      description: row.description ?? null,
      positionType: row.positionType ?? null,
      managementLevel: row.managementLevel ?? null,
      capacity: row.capacity,
      isManagerial: row.isManagerial,
      status: row.status,
      responsibilities: (responsibilitiesByPosition.get(row.id) ?? []).map(
        mapFacetIntervalsForSnapshot.responsibility,
      ),
      authorities: (authoritiesByPosition.get(row.id) ?? []).map(
        mapFacetIntervalsForSnapshot.authority,
      ),
      conditions: (conditionsByPosition.get(row.id) ?? []).map(
        mapFacetIntervalsForSnapshot.condition,
      ),
    })),
    positionRelations: relations.map((row) => {
      const mapped = mapLivePositionRelationToSnapshotRow(row);
      return {
        ...mapped,
        parentPositionTitle:
          mapped.parentPositionTitle ||
          positionTitleById.get(row.parentPositionId) ||
          "",
        childPositionTitle:
          mapped.childPositionTitle ||
          positionTitleById.get(row.childPositionId) ||
          "",
      };
    }),
    jobFamilies: jobFamilies.map((row) => ({
      entityId: row.id,
      parentEntityId: row.parentId,
      name: row.name,
      code: row.code,
      description: row.description,
      status: row.status,
    })),
    jobLevels: jobLevels.map((row) => ({
      entityId: row.id,
      name: row.name,
      code: row.code,
      rank: row.rank,
      description: row.description,
    })),
    jobs: resolvedJobViews.map((row) => {
      const live = liveJobById.get(row.id) ?? {};
      const family = live.jobFamilyId ? jobFamilyById.get(live.jobFamilyId) : null;
      const level = live.jobLevelId ? jobLevelById.get(live.jobLevelId) : null;
      return {
        entityId: row.id,
        jobFamilyEntityId: row.jobFamilyId ?? live.jobFamilyId ?? null,
        jobFamilyName: family?.name ?? null,
        jobLevelEntityId: row.jobLevelId ?? live.jobLevelId ?? null,
        jobLevelName: level?.name ?? null,
        parentJobEntityId: row.parentJobId ?? live.parentJobId ?? null,
        title: row.title,
        code: row.code,
        purpose: live.purpose ?? null,
        supplementaryDescription: live.supplementaryDescription ?? null,
        qualificationConditions: live.qualificationConditions ?? null,
        status: row.status,
      };
    }),
    positionJobLinks: mergedPositionJobLinks.map((link) => ({
      positionEntityId: link.positionId,
      jobEntityId: link.jobId,
      positionTitle: positionTitleById.get(link.positionId) ?? "",
      jobTitle: jobTitleById.get(link.jobId) ?? "",
      validFrom: link.validFrom,
      validTo: link.validTo,
      employeeCountAtCapture: link.employeeCount ?? 0,
    })),
    ...(await captureLiveEmployeeAssignmentsSnapshot(prisma, { companyId })),
  };
};

/** Capture ساختار عملیاتی بدون انتساب کارمند — برای بذر/تعمیر snapshot پیش‌نویس. */
export const captureLiveStructureWithoutAssignments = async (prisma, { companyId, asOfDate }) => {
  const payload = await captureLiveOrgStructureSnapshot(prisma, { companyId, asOfDate });
  return {
    ...payload,
    employeePositionAssignments: [],
    employeeJobAssignments: [],
  };
};

export const snapshotPayloadFromVersionContent = (content) => ({
  captureAsOfDate: content.captureAsOfDate,
  orgLevels: content.orgLevels,
  departments: content.departments,
  positions: content.positions,
  positionRelations: content.positionRelations,
  jobFamilies: content.jobFamilies,
  jobLevels: content.jobLevels,
  jobs: content.jobs,
  positionJobLinks: content.positionJobLinks,
  employeePositionAssignments: content.employeePositionAssignments ?? [],
  employeeJobAssignments: content.employeeJobAssignments ?? [],
});