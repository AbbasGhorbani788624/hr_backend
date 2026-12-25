import { formatDate } from "../../utils/dates.js";
import { resolveEmployeeProfile } from "../profile-resolution/profile-resolution.service.js";
import { buildEmployeeOrgContext } from "../org-structure/employee-org-context.service.js";
import { buildEmployeeOrgPlacement } from "../org-structure/employee-org-placement.service.js";
import { assertProfileResolutionActor } from "../profile-resolution/profile-resolution.authorization.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";
import {
  buildOwnerDescriptors,
  loadProfilesEffectiveOnDate,
} from "../profile-resolution/profile-resolution.shared.js";
import { ownerIdForScope } from "../profile-resolution/profile-resolution.shared.js";
import { operationalPositionRelationWhereOnDate } from "../positions/position-relation-interval.js";

const competencyModelByScope = {
  DEPARTMENT: "departmentCompetency",
  POSITION: "positionCompetency",
  JOB: "jobCompetency",
  EMPLOYEE: "personCompetency",
};

const competencyOwnerFieldByScope = {
  DEPARTMENT: "departmentId",
  POSITION: "positionId",
  JOB: "jobId",
  EMPLOYEE: "employeeId",
};

const serializeDecimal = (value) => value?.toString?.() ?? value ?? null;

const loadAssignedCompetencies = async (
  prisma,
  { companyId, profileByScopeOwner, descriptors, source },
) => {
  const rows = await Promise.all(
    descriptors.map(async (descriptor) => {
      const profile = profileByScopeOwner.get(
        `${descriptor.scope}:${descriptor.ownerId}`,
      );
      const modelName = competencyModelByScope[descriptor.scope];
      if (!profile || !modelName) {
        return [];
      }

      const ownerField = competencyOwnerFieldByScope[descriptor.scope];
      return prisma[modelName].findMany({
        where: {
          companyId,
          [ownerField]: descriptor.ownerId,
          profileId: profile.id,
          source,
          status: { in: ["ACTIVE", "SUPERSEDED"] },
        },
        select: {
          id: true,
          source: true,
          description: true,
          importance: true,
          weight: true,
          assessmentMethod: true,
          competency: {
            select: {
              id: true,
              name: true,
              code: true,
              description: true,
              competencyType: true,
            },
          },
          ...(descriptor.scope === "POSITION" || descriptor.scope === "JOB"
            ? {
                requiredLevel: {
                  select: { id: true, level: true, title: true },
                },
              }
            : {
                expectedLevel: {
                  select: { id: true, level: true, title: true },
                },
              }),
        },
        orderBy: [{ competencyId: "asc" }, { id: "asc" }],
      }).then((items) =>
        items.map((item) => {
          const level = item.requiredLevel ?? item.expectedLevel;
          return {
            id: item.id,
            source: item.source,
            title: item.competency.name,
            description: item.description ?? item.competency.description,
            type: item.competency.competencyType,
            level: level
              ? { id: level.id, rank: level.level, title: level.title }
              : null,
            importance: item.importance,
            weight: serializeDecimal(item.weight),
            assessmentMethod: item.assessmentMethod,
            competency: item.competency,
          };
        }),
      );
    }),
  );
  return rows.flat();
};

const loadDepartmentReadOnlyView = async (
  prisma,
  { companyId, departmentId, asOfDate },
) => {
  if (!departmentId) {
    return null;
  }
  const department = await prisma.department.findFirst({
    where: { id: departmentId, companyId, status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      mission: true,
      process: true,
      supplementaryDescription: true,
    },
  });
  if (!department) {
    return null;
  }

  const asOf = new Date(`${asOfDate}T00:00:00.000Z`);
  const [positions, assignments] = await Promise.all([
    prisma.position.findMany({
      where: { companyId, departmentId, status: "ACTIVE" },
      select: { id: true, title: true, positionCode: true },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    }),
    prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        workDepartmentId: departmentId,
        status: "ACTIVE",
        deletedAt: null,
        startDate: { lte: asOf },
        OR: [{ endDate: null }, { endDate: { gte: asOf } }],
      },
      select: {
        employeeId: true,
        positionId: true,
        employee: {
          select: {
            person: { select: { firstName: true, lastName: true } },
          },
        },
        position: { select: { id: true, title: true, positionCode: true } },
      },
      orderBy: [{ employeeId: "asc" }, { positionId: "asc" }],
    }),
  ]);
  const positionIds = positions.map((position) => position.id);
  const positionRelations =
    positionIds.length === 0
      ? []
      : await prisma.positionRelation.findMany({
          where: {
            companyId,
            parentPositionId: { in: positionIds },
            childPositionId: { in: positionIds },
            ...operationalPositionRelationWhereOnDate(asOfDate),
          },
          select: {
            id: true,
            parentPositionId: true,
            childPositionId: true,
            relationType: true,
            description: true,
          },
        });

  return {
    ...department,
    positions,
    people: assignments.map((assignment) => ({
      employeeId: assignment.employeeId,
      name: [
        assignment.employee.person.firstName,
        assignment.employee.person.lastName,
      ]
        .filter(Boolean)
        .join(" ")
        .trim(),
      position: assignment.position,
    })),
    positionRelations,
  };
};

export const getSelfAssignedProfileContent = async (
  prisma,
  { userId, asOfDate },
) => {
  const { id: employeeId, companyId } = await getAuthenticatedEmployee(
    prisma,
    userId,
  );
  const resolved = await resolveEmployeeProfile(prisma, {
    companyId,
    employeeId,
    actorUserId: userId,
    asOfDate,
  });
  const context = resolved.context;
  const asOf = new Date(`${asOfDate}T00:00:00.000Z`);
  const [activePositionAssignments, activeJobAssignments] = await Promise.all([
    prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        employeeId,
        status: "ACTIVE",
        deletedAt: null,
        startDate: { lte: asOf },
        OR: [{ endDate: null }, { endDate: { gte: asOf } }],
      },
      select: {
        positionId: true,
        position: { select: { title: true } },
      },
    }),
    prisma.employeeJobAssignment.findMany({
      where: {
        companyId,
        employeeId,
        status: "ACTIVE",
        startDate: { lte: asOf },
        OR: [{ endDate: null }, { endDate: { gte: asOf } }],
      },
      select: {
        jobId: true,
        job: { select: { title: true } },
      },
    }),
  ]);
  const ownerDescriptors = [
    ...buildOwnerDescriptors({
      companyId,
      employeeId,
      workDepartmentId: context.workDepartmentId,
    }).filter((descriptor) =>
      ["DEPARTMENT", "EMPLOYEE"].includes(descriptor.scope),
    ),
    ...activePositionAssignments.flatMap((assignment) =>
      buildOwnerDescriptors({
        companyId,
        positionId: assignment.positionId,
      }).filter((descriptor) => descriptor.scope === "POSITION"),
    ),
    ...activeJobAssignments.flatMap((assignment) =>
      buildOwnerDescriptors({
        companyId,
        jobId: assignment.jobId,
      }).filter((descriptor) => descriptor.scope === "JOB"),
    ),
  ];
  const uniqueDescriptors = [
    ...new Map(
      ownerDescriptors.map((descriptor) => [
        `${descriptor.scope}:${descriptor.ownerId}`,
        descriptor,
      ]),
    ).values(),
  ];

  const visibleScopes = ["DEPARTMENT", "POSITION", "JOB", "EMPLOYEE"];
  const descriptors = uniqueDescriptors.filter((item) =>
    visibleScopes.includes(item.scope),
  );
  const [managerProfiles, aiProfiles, department] = await Promise.all([
    loadProfilesEffectiveOnDate(
      prisma,
      descriptors,
      asOfDate,
      "MANAGER",
    ),
    loadProfilesEffectiveOnDate(prisma, descriptors, asOfDate, "AI"),
    loadDepartmentReadOnlyView(prisma, {
      companyId,
      departmentId: context.workDepartmentId,
      asOfDate,
    }),
  ]);

  const managerProfileIds = [...managerProfiles.values()].map(
    (profile) => profile.id,
  );
  const goals = managerProfileIds.length
    ? await prisma.performanceGoalDefinition.findMany({
        where: {
          companyId,
          profileId: { in: managerProfileIds },
          status: "ACTIVE",
        },
        select: {
          id: true,
          profileId: true,
          title: true,
          description: true,
          measurementMethod: true,
          targetValue: true,
          unit: true,
          weight: true,
          priority: true,
          sortOrder: true,
          profile: {
            select: {
              id: true,
              scope: true,
              companyId: true,
              departmentId: true,
              positionId: true,
              jobId: true,
              employeeId: true,
            },
          },
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      })
    : [];

  const ownerNameById = new Map([
    ...activePositionAssignments.map((assignment) => [
      `POSITION:${assignment.positionId}`,
      assignment.position.title,
    ]),
    ...activeJobAssignments.map((assignment) => [
      `JOB:${assignment.jobId}`,
      assignment.job.title,
    ]),
  ]);
  const labelByScope = {
    DEPARTMENT: department?.name ?? context.workDepartment?.name ?? "واحد سازمانی",
    POSITION: "پست سازمانی",
    JOB: "شغل",
    EMPLOYEE: [context.employee.firstName, context.employee.lastName]
      .filter(Boolean)
      .join(" ")
      .trim(),
  };
  const groupFor = (descriptor, profiles) => {
    const profile = profiles.get(
      `${descriptor.scope}:${descriptor.ownerId}`,
    );
    return {
      scope: descriptor.scope,
      ownerId: descriptor.ownerId,
      ownerName:
        ownerNameById.get(`${descriptor.scope}:${descriptor.ownerId}`) ??
        labelByScope[descriptor.scope],
      profileId: profile?.id ?? null,
      profileVersion: profile?.version ?? null,
    };
  };

  const competencyGroups = await Promise.all(
    ["MANAGER", "AI"].map(async (source) => {
      const profiles = source === "MANAGER" ? managerProfiles : aiProfiles;
      return {
        source,
        owners: await Promise.all(
          descriptors.map(async (descriptor) => ({
            ...groupFor(descriptor, profiles),
            items: await loadAssignedCompetencies(prisma, {
              companyId,
              profileByScopeOwner: profiles,
              descriptors: [descriptor],
              source,
            }),
          })),
        ),
      };
    }),
  );

  return {
    asOfDate,
    department,
    goals: descriptors.map((descriptor) => {
      const ownerId = ownerIdForScope(descriptor.scope, {
        companyId,
        departmentId: descriptor.scope === "DEPARTMENT" ? descriptor.ownerId : null,
        positionId: descriptor.scope === "POSITION" ? descriptor.ownerId : null,
        jobId: descriptor.scope === "JOB" ? descriptor.ownerId : null,
        employeeId: descriptor.scope === "EMPLOYEE" ? descriptor.ownerId : null,
      });
      const managerProfile = managerProfiles.get(
        `${descriptor.scope}:${descriptor.ownerId}`,
      );
      return {
        ...groupFor(descriptor, managerProfiles),
        ownerId,
        items: goals
          .filter((goal) => goal.profileId === managerProfile?.id)
          .map((goal) => ({
            id: goal.id,
            title: goal.title,
            description: goal.description,
            measurementMethod: goal.measurementMethod,
            targetValue: serializeDecimal(goal.targetValue),
            unit: goal.unit,
            weight: serializeDecimal(goal.weight),
            priority: goal.priority,
            sortOrder: goal.sortOrder,
          })),
      };
    }),
    competencies: competencyGroups,
  };
};

export const getSelfOrgSummary = async (prisma, { userId, asOfDate }) => {
  const { id: employeeId, companyId } = await getAuthenticatedEmployee(
    prisma,
    userId,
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

  const org = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });

  return {
    employee: {
      id: employee.id,
      companyId,
      employeeCode: employee.employeeCode,
      employmentStatus: employee.employmentStatus,
      name: [employee.person.firstName, employee.person.lastName]
        .filter(Boolean)
        .join(" ")
        .trim(),
    },
    org: {
      ...org,
      asOfDate: formatDate(org.asOfDate) ?? org.asOfDate,
    },
  };
};

export const getSelfProfileResolution = async (
  prisma,
  { userId, asOfDate },
) => {
  const { id: employeeId, companyId } = await getAuthenticatedEmployee(
    prisma,
    userId,
  );

  return resolveEmployeeProfile(prisma, {
    companyId,
    employeeId,
    actorUserId: userId,
    asOfDate,
  });
};

export const getSelfOrgPlacement = async (prisma, { userId, asOfDate }) => {
  const { id: employeeId, companyId } = await getAuthenticatedEmployee(
    prisma,
    userId,
  );

  return buildEmployeeOrgPlacement(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });
};

export const getEmployeeOrgPlacement = async (
  prisma,
  { userId, companyId, employeeId, asOfDate },
) => {
  await assertProfileResolutionActor(prisma, {
    userId,
    companyId,
    employeeId,
  });

  return buildEmployeeOrgPlacement(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });
};