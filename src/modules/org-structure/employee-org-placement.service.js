import { assignmentOverlapWindow } from "./position-job-assignment-pairs.util.js";
import {
  buildEmployeeOrgContext,
  buildReportingChain,
  resolveDirectReportsForPosition,
} from "./employee-org-context.service.js";
import { resolvePrimaryPositionAssignment } from "../profile-resolution/assignment-resolution.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { resolveDepartmentAsOf } from "../org-structure-temporal/structural-as-of.service.js";

const MAX_SUBORDINATE_DEPTH = 6;
const MAX_DEPARTMENT_HOPS = 24;

const buildDepartmentPathToRoot = async (
  prisma,
  { companyId, departmentId, asOfDate = null },
) => {
  const path = [];
  let currentId = departmentId;
  const seen = new Set();

  for (let hop = 0; hop < MAX_DEPARTMENT_HOPS && currentId; hop += 1) {
    if (seen.has(currentId)) {
      break;
    }
    seen.add(currentId);

    const asOfIso =
      asOfDate != null ? toDateOnly(asOfDate) : toDateOnly(new Date());
    const snapshot = await resolveDepartmentAsOf(prisma, {
      companyId,
      departmentId: currentId,
      asOfDate: asOfIso,
    });
    if (!snapshot || snapshot.status !== "ACTIVE") {
      break;
    }
    let organizationalLevelTitle = null;
    if (snapshot.organizationalLevelId) {
      const level = await prisma.departmentOrganizationalLevelInterval.findMany({
        where: { companyId, levelId: snapshot.organizationalLevelId },
      });
      const onDate = level.find((row) => {
        const start = toDateOnly(row.validFrom);
        const end = row.validTo ? toDateOnly(row.validTo) : null;
        return start <= asOfIso && (end == null || end > asOfIso);
      });
      organizationalLevelTitle = onDate?.name ?? null;
    }
    path.push({
      id: snapshot.id,
      name: snapshot.name,
      code: null,
      organizationalLevelTitle,
    });
    currentId = snapshot.parentId;
  }

  return path;
};

const loadDepartmentPeersAndChildren = async (
  prisma,
  { companyId, departmentId },
) => {
  const current = await prisma.department.findFirst({
    where: { id: departmentId, companyId },
    select: { id: true, parentId: true },
  });
  if (!current) {
    return { siblings: [], children: [] };
  }

  const [siblings, children] = await Promise.all([
    current.parentId
      ? prisma.department.findMany({
          where: {
            companyId,
            parentId: current.parentId,
            status: "ACTIVE",
            id: { not: departmentId },
          },
          select: {
            id: true,
            name: true,
            code: true,
            organizationalLevel: { select: { name: true } },
          },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: 50,
        })
      : [],
    prisma.department.findMany({
      where: {
        companyId,
        parentId: departmentId,
        status: "ACTIVE",
      },
      select: {
        id: true,
        name: true,
        code: true,
        organizationalLevel: { select: { name: true } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 50,
    }),
  ]);

  return { siblings, children };
};

const buildSubordinateTree = async (
  prisma,
  { companyId, positionId, asOfDate, depth = 0, visited = new Set() },
) => {
  if (depth >= MAX_SUBORDINATE_DEPTH || visited.has(positionId)) {
    return [];
  }
  visited.add(positionId);

  const direct = await resolveDirectReportsForPosition(prisma, {
    companyId,
    positionId,
    asOfDate,
  });

  const nodes = [];
  for (const row of direct) {
    const children = await buildSubordinateTree(prisma, {
      companyId,
      positionId: row.positionId,
      asOfDate,
      depth: depth + 1,
      visited: new Set(visited),
    });

    nodes.push({
      positionId: row.positionId,
      positionTitle: row.positionTitle,
      occupantEmployeeId: row.occupantEmployeeId,
      occupantName: row.occupantName,
      vacant: row.vacant,
      ambiguousOccupant: row.ambiguousOccupant,
      relation: depth === 0 ? "DIRECT" : "INDIRECT",
      children,
    });
  }

  return nodes;
};

const personDisplayName = (person) => {
  if (!person) {
    return null;
  }
  const name = `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim();
  return name.length > 0 ? name : null;
};

export const buildEmployeeOrgPlacement = async (
  prisma,
  { companyId, employeeId, asOfDate = new Date() },
) => {
  const company = await prisma.company.findFirst({
    where: { id: companyId, isActive: true },
    select: { id: true, name: true },
  });

  const employeeRow = await prisma.employee.findFirst({
    where: { id: employeeId, companyId },
    select: {
      id: true,
      employeeCode: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });

  const org = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });

  const primaryPosition = await resolvePrimaryPositionAssignment(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });

  let managerChain = [];
  let subordinateTree = [];
  let departmentContext = null;
  let positionJobLink = null;
  let myPositionId = null;

  if (primaryPosition?.positionId) {
    myPositionId = primaryPosition.positionId;

    const upward = await buildReportingChain(prisma, {
      companyId,
      positionId: primaryPosition.positionId,
      asOfDate,
    });

    managerChain = await Promise.all(
      upward.map(async (hop, index) => {
        const deptRow = hop.positionId
          ? await prisma.position.findFirst({
              where: { id: hop.positionId, companyId },
              select: { department: { select: { name: true } } },
            })
          : null;
        return {
          hop: index + 1,
          isDirectManager: index === 0,
          positionId: hop.positionId ?? null,
          positionTitle: hop.positionTitle,
          departmentName: deptRow?.department?.name ?? null,
          occupantName: hop.occupantName,
          occupantEmployeeId: hop.occupantEmployeeId ?? null,
          vacantReason: hop.occupantName ? null : "PARENT_POSITION_VACANT",
        };
      }),
    );

    subordinateTree = await buildSubordinateTree(prisma, {
      companyId,
      positionId: primaryPosition.positionId,
      asOfDate,
    });

    const positionRow = await prisma.employeePositionAssignment.findFirst({
      where: { id: primaryPosition.id, companyId },
      select: {
        positionId: true,
        workDepartmentId: true,
        position: {
          select: {
            departmentId: true,
            title: true,
            description: true,
          },
        },
      },
    });

    const departmentId =
      positionRow?.workDepartmentId ??
      positionRow?.position?.departmentId ??
      null;

    if (departmentId) {
      const pathToRoot = await buildDepartmentPathToRoot(prisma, {
        companyId,
        departmentId,
        asOfDate,
      });
      const peers = await loadDepartmentPeersAndChildren(prisma, {
        companyId,
        departmentId,
      });
      departmentContext = {
        currentDepartmentId: departmentId,
        pathToRoot,
        siblingDepartments: peers.siblings,
        childDepartments: peers.children,
      };
    }

    const primaryJob = org.job;
    if (primaryJob?.jobId) {
      const overlap = assignmentOverlapWindow(
        primaryPosition.startDate,
        primaryPosition.endDate,
        primaryJob.startDate,
        primaryJob.endDate,
      );
      positionJobLink = {
        positionId: primaryPosition.positionId,
        positionTitle: positionRow?.position?.title ?? org.position?.positionTitle,
        jobId: primaryJob.jobId,
        jobTitle: primaryJob.jobTitle,
        linkStatus: "VALID",
        linkId: null,
        effectiveFrom: overlap?.effectiveFrom ?? null,
        effectiveTo: overlap?.effectiveTo ?? null,
      };
    } else {
      positionJobLink = {
        positionId: primaryPosition.positionId,
        positionTitle: positionRow?.position?.title ?? org.position?.positionTitle,
        jobId: null,
        jobTitle: null,
        linkStatus: "JOB_NOT_ASSIGNED",
        linkId: null,
        effectiveFrom: null,
        effectiveTo: null,
      };
    }
  }

  return {
    company: company ? { id: company.id, name: company.name } : null,
    employee: employeeRow
      ? {
          id: employeeRow.id,
          name: personDisplayName(employeeRow.person) ?? "کارمند",
          employeeCode: employeeRow.employeeCode ?? null,
        }
      : null,
    asOfDate: org.asOfDate,
    myPositionId,
    org,
    managerChain,
    subordinateTree,
    subordinateTreeMeta: {
      maxDepth: MAX_SUBORDINATE_DEPTH,
    },
    department: departmentContext,
    positionJobLink,
  };
};