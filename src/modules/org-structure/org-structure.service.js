import { createError } from "../../errors/error.js";
import { assertDepartmentActor, DEPARTMENT_ACTIONS } from "../departments/department.authorization.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { listActiveManagerialRelations } from "../positions/position-relation.service.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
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

  const [departments, positions, relations, jobs] = await Promise.all([
    prisma.department.findMany({
      where: { companyId, status: "ACTIVE" },
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        name: true,
        code: true,
        parentId: true,
        managerPositionId: true,
        organizationalLevel: { select: { id: true, name: true, rank: true } },
        managerPosition: { select: { id: true, title: true } },
        parent: { select: { id: true, name: true } },
      },
    }),
    prisma.position.findMany({
      where: { companyId, status: "ACTIVE" },
      orderBy: [{ title: "asc" }],
      select: {
        id: true,
        title: true,
        positionCode: true,
        departmentId: true,
        department: { select: { id: true, name: true } },
        capacity: true,
      },
    }),
    listActiveManagerialRelations(prisma, companyId),
    prisma.job.findMany({
      where: { companyId, status: "ACTIVE" },
      select: { id: true, title: true },
    }),
  ]);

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

  const positionJobLinks = await prisma.positionJobRequirement.findMany({
    where: { companyId },
    select: {
      id: true,
      positionId: true,
      jobId: true,
      validFrom: true,
      validTo: true,
      job: { select: { title: true } },
      position: { select: { title: true } },
    },
  });

  const activeLinks = positionJobLinks.filter((link) => {
    const from = toDateOnly(link.validFrom);
    const to = link.validTo ? toDateOnly(link.validTo) : null;
    if (from > asOf) return false;
    if (to != null && to < asOf) return false;
    return true;
  });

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
      positionsWithoutJobLink: positions.filter((p) => !positionsWithJobLink.has(p.id))
        .length,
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