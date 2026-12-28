import { createError } from "../../errors/error.js";
import { assertDepartmentActor, DEPARTMENT_ACTIONS } from "../departments/department.authorization.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { listActiveManagerialRelations } from "../positions/position-relation.service.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { listDerivedPositionJobLinks } from "./position-job-derived-links.service.js";
import {
  listStructuralPositionJobLinksOnDate,
  mergeStructuralAndDerivedPositionJobLinks,
} from "../position-job-requirements/position-job-requirement-query.service.js";
import {
  buildDepartmentsAsOfView,
  buildJobsAsOfView,
  buildPositionsAsOfView,
} from "../org-structure-temporal/structural-as-of.service.js";
import {
  buildEmployeeOrgContext,
  listActiveOccupantsForPositions,
  resolveDepartmentManager,
} from "./employee-org-context.service.js";

export const getOrgStructureOverview = async (
  prisma,
  { companyId, actorUserId, asOfDate = new Date() },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.READ,
  });

  const asOf = toDateOnly(asOfDate);

  const [departmentSnapshots, positionSnapshots, relations, jobSnapshots] =
    await Promise.all([
      buildDepartmentsAsOfView(prisma, {
        companyId,
        asOfDate: asOf,
        statusFilter: "ACTIVE",
      }),
      buildPositionsAsOfView(prisma, {
        companyId,
        asOfDate: asOf,
        statusFilter: "ACTIVE",
      }),
      listActiveManagerialRelations(prisma, companyId, asOf),
      buildJobsAsOfView(prisma, {
        companyId,
        asOfDate: asOf,
        statusFilter: "ACTIVE",
      }),
    ]);

  const departments = departmentSnapshots.map((dept) => ({
    id: dept.id,
    name: dept.name,
    code: null,
    parentId: dept.parentId,
    managerPositionId: dept.managerPositionId,
    organizationalLevel: dept.organizationalLevel
      ? {
          id: dept.organizationalLevel.id,
          name: dept.organizationalLevel.name,
          rank: null,
        }
      : null,
    managerPosition: null,
    parent: null,
  }));

  const parentNameById = new Map(departments.map((d) => [d.id, d.name]));
  for (const dept of departments) {
    if (dept.parentId && parentNameById.has(dept.parentId)) {
      dept.parent = { id: dept.parentId, name: parentNameById.get(dept.parentId) };
    }
  }

  const positions = positionSnapshots.map((pos) => ({
    id: pos.id,
    title: pos.title,
    positionCode: pos.positionCode,
    departmentId: pos.departmentId,
    department: pos.department,
    capacity: pos.capacity,
  }));

  const jobs = jobSnapshots.map((job) => ({
    id: job.id,
    title: job.title,
  }));

  const positionIds = positions.map((p) => p.id);
  const occupantsMap = await listActiveOccupantsForPositions(prisma, {
    companyId,
    positionIds,
    asOfDate,
  });

  const departmentsEnriched = await Promise.all(
    departments.map(async (dept) => {
      let resolvedManager = null;
      if (dept.managerPositionId) {
        resolvedManager = await resolveDepartmentManager(prisma, {
          companyId,
          departmentId: dept.id,
          managerPositionId: dept.managerPositionId,
          asOfDate: asOf,
        });
      }
      return {
        ...dept,
        resolvedManager: resolvedManager
          ? {
              managerPositionId: resolvedManager.managerPositionId,
              managerEmployee: resolvedManager.managerEmployee,
              ambiguous: Boolean(resolvedManager.ambiguous),
            }
          : {
              managerPositionId: null,
              managerEmployee: null,
              ambiguous: false,
            },
      };
    }),
  );

  const childCountByParent = new Map();
  for (const rel of relations) {
    childCountByParent.set(
      rel.parentPositionId,
      (childCountByParent.get(rel.parentPositionId) ?? 0) + 1,
    );
  }

  const positionsEnriched = positions.map((pos) => ({
    ...pos,
    occupants: occupantsMap.get(pos.id) ?? [],
    occupantCount: (occupantsMap.get(pos.id) ?? []).length,
    childPositionCount: childCountByParent.get(pos.id) ?? 0,
    hasStructuralDepartment: Boolean(pos.departmentId),
  }));

  const [derivedLinkRows, structuralLinkRows] = await Promise.all([
    listDerivedPositionJobLinks(prisma, {
      companyId,
      asOfDate: asOf,
    }),
    listStructuralPositionJobLinksOnDate(prisma, {
      companyId,
      asOfDate: asOf,
    }),
  ]);

  const mergedLinkRows = mergeStructuralAndDerivedPositionJobLinks(
    structuralLinkRows,
    derivedLinkRows,
  );

  const jobTitleById = new Map(jobs.map((j) => [j.id, j.title]));
  const positionTitleById = new Map(positions.map((p) => [p.id, p.title]));

  const activeLinks = mergedLinkRows.map((link) => ({
    id: link.id,
    positionId: link.positionId,
    jobId: link.jobId,
    validFrom: link.validFrom,
    validTo: link.validTo,
    employeeCount: link.employeeCount,
    timing: link.timing,
    job: { title: jobTitleById.get(link.jobId) ?? null },
    position: { title: positionTitleById.get(link.positionId) ?? null },
  }));

  const positionsWithJobLink = new Set(activeLinks.map((l) => l.positionId));

  return {
    asOfDate: asOf,
    departments: departmentsEnriched,
    positions: positionsEnriched,
    positionRelations: relations,
    jobs,
    positionJobLinks: activeLinks,
    stats: {
      departmentCount: departments.length,
      positionCount: positions.length,
      positionsWithoutParent: positions.filter(
        (p) => !relations.some((r) => r.childPositionId === p.id),
      ).length,
      positionsWithoutJobLink: positions.filter((p) => {
        const hasOccupant = (occupantsMap.get(p.id) ?? []).length > 0;
        return hasOccupant && !positionsWithJobLink.has(p.id);
      }).length,
      departmentsWithoutManagerPosition: departments.filter((d) => !d.managerPositionId)
        .length,
      departmentsWithVacantManagerSeat: departmentsEnriched.filter(
        (d) =>
          d.managerPositionId &&
          !d.resolvedManager?.managerEmployee &&
          !d.resolvedManager?.ambiguous,
      ).length,
      vacantPositions: positionsEnriched.filter((p) => p.occupantCount === 0).length,
    },
  };
};

export const getDerivedPositionJobLinksForCompany = async (
  prisma,
  { companyId, actorUserId, asOfDate = new Date(), includeAllHistory = false },
) => {
  await assertOrganizationPermission(
    prisma,
    actorUserId,
    companyId,
    PERMISSIONS.EMPLOYEES_READ,
  );

  const asOf = toDateOnly(asOfDate);
  const titleAsOf = includeAllHistory ? toDateOnly(new Date()) : asOf;
  const [links, jobSnapshots, positionSnapshots] = await Promise.all([
    listDerivedPositionJobLinks(prisma, {
      companyId,
      asOfDate: includeAllHistory ? null : asOf,
    }),
    buildJobsAsOfView(prisma, {
      companyId,
      asOfDate: titleAsOf,
      statusFilter: null,
    }),
    buildPositionsAsOfView(prisma, {
      companyId,
      asOfDate: titleAsOf,
      statusFilter: null,
    }),
  ]);

  const jobTitleById = new Map(jobSnapshots.map((j) => [j.id, j.title]));
  const positionTitleById = new Map(positionSnapshots.map((p) => [p.id, p.title]));

  return {
    asOfDate: includeAllHistory ? null : asOf,
    links: links.map((link) => ({
      ...link,
      position: { title: positionTitleById.get(link.positionId) ?? null },
      job: { title: jobTitleById.get(link.jobId) ?? null },
    })),
  };
};

export const getEmployeeOrgSummary = async (
  prisma,
  { companyId, employeeId, actorUserId, asOfDate },
) => {
  await assertOrganizationPermission(
    prisma,
    actorUserId,
    companyId,
    PERMISSIONS.EMPLOYEES_READ,
  );

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId },
    select: {
      id: true,
      employeeCode: true,
      employmentStatus: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });

  if (!employee) {
    throw createError("کارمند در این شرکت پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
  }

  const org = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });

  return {
    employee: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      employmentStatus: employee.employmentStatus,
      name: [employee.person.firstName, employee.person.lastName]
        .filter(Boolean)
        .join(" ")
        .trim(),
    },
    org,
  };
};