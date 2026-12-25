import { createError } from "../../errors/error.js";
import { resolveWorkDepartmentId } from "../departments/work-department.js";
import { buildEffectiveCompetenciesFromContext } from "../competency-effective/competency-effective-resolution.service.js";
import {
  resolvePrimaryJobAssignment,
  resolvePrimaryPositionAssignment,
  toDateOnly,
} from "./assignment-resolution.js";
import { assignmentOverlapWindow } from "../org-structure/position-job-assignment-pairs.util.js";
import { assertProfileResolutionActor } from "./profile-resolution.authorization.js";
import {
  buildOwnerDescriptors,
  loadProfilesEffectiveOnDate,
  ownerIdForScope,
} from "./profile-resolution.shared.js";

/** Phase 7 snapshot policy (documented; enforced in Phase 7). */
export const POSITION_JOB_REQUIREMENT_SNAPSHOT_POLICY = {
  VALID: "snapshot_allowed",
  INVALID: "snapshot_forbidden",
  NOT_APPLICABLE: "follow_product_default",
};

const definitionSelect = {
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
  source: true,
  status: true,
  profile: {
    select: {
      id: true,
      version: true,
      status: true,
      scope: true,
      companyId: true,
      departmentId: true,
      positionId: true,
      jobId: true,
      employeeId: true,
    },
  },
};

const mapGoalItem = (definition, relationshipType = "DIRECT") => ({
  kind: "GOAL_DEFINITION",
  data: {
    id: definition.id,
    title: definition.title,
    description: definition.description,
    measurementMethod: definition.measurementMethod,
    targetValue: definition.targetValue?.toString?.() ?? definition.targetValue ?? null,
    unit: definition.unit,
    weight: definition.weight?.toString?.() ?? definition.weight ?? null,
    priority: definition.priority,
    sortOrder: definition.sortOrder,
    source: definition.source,
  },
  source: definition.source,
  scope: definition.profile.scope,
  ownerId: ownerIdForScope(definition.profile.scope, {
    companyId: definition.profile.companyId,
    departmentId: definition.profile.departmentId,
    positionId: definition.profile.positionId,
    jobId: definition.profile.jobId,
    employeeId: definition.profile.employeeId,
  }),
  profileId: definition.profile.id,
  profileVersion: definition.profile.version,
  relationshipType,
});

const loadActiveGoalDefinitions = async (prisma, companyId, profileIds) => {
  if (profileIds.length === 0) {
    return [];
  }

  const rows = await prisma.performanceGoalDefinition.findMany({
    where: {
      companyId,
      profileId: { in: profileIds },
      status: "ACTIVE",
    },
    select: definitionSelect,
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });

  return rows.filter(
    (row) =>
      row.status === "ACTIVE" &&
      row.profile &&
      (row.profile.status === "ACTIVE" || row.profile.status === "SUPERSEDED"),
  );
};

const expandGoalsWithAlignments = async (prisma, companyId, baseDefinitions) => {
  const byId = new Map(baseDefinitions.map((row) => [row.id, row]));
  const baseIds = [...byId.keys()];
  if (baseIds.length === 0) {
    return { definitions: [], alignmentEdges: [] };
  }

  const alignments = await prisma.goalAlignment.findMany({
    where: {
      companyId,
      OR: [
        { fromDefinitionId: { in: baseIds } },
        { toDefinitionId: { in: baseIds } },
      ],
    },
    select: {
      id: true,
      fromDefinitionId: true,
      toDefinitionId: true,
      alignmentType: true,
    },
  });

  const extraIds = new Set();
  for (const edge of alignments) {
    if (!byId.has(edge.fromDefinitionId)) {
      extraIds.add(edge.fromDefinitionId);
    }
    if (!byId.has(edge.toDefinitionId)) {
      extraIds.add(edge.toDefinitionId);
    }
  }

  if (extraIds.size > 0) {
    const extra = await prisma.performanceGoalDefinition.findMany({
      where: {
        companyId,
        id: { in: [...extraIds] },
        status: "ACTIVE",
      },
      select: definitionSelect,
    });
    for (const row of extra) {
      if (
        row.profile &&
        (row.profile.status === "ACTIVE" || row.profile.status === "SUPERSEDED")
      ) {
        byId.set(row.id, row);
      }
    }
  }

  return { definitions: [...byId.values()], alignmentEdges: alignments };
};

const loadHumanEmployeeInput = async (
  prisma,
  {
    companyId,
    employeeId,
    positionAssignmentId,
    jobAssignmentId,
  },
) => {
  const profile = await prisma.employeeProfile.findFirst({
    where: { companyId, employeeId },
    select: {
      id: true,
      sections: {
        where: {
          OR: [
            {
              subject: "PERSON",
              jobAssignmentId: null,
              positionAssignmentId: null,
            },
            ...(positionAssignmentId
              ? [{ positionAssignmentId }]
              : []),
            ...(jobAssignmentId ? [{ jobAssignmentId }] : []),
          ],
        },
        select: {
          id: true,
          kind: true,
          subject: true,
          description: true,
          positionAssignmentId: true,
          jobAssignmentId: true,
          performanceEntries: {
            select: {
              id: true,
              title: true,
              description: true,
            },
          },
          competencyEntries: {
            select: {
              id: true,
              competencyId: true,
              evidence: true,
            },
          },
        },
      },
    },
  });

  return profile ?? { id: null, sections: [] };
};

export const resolveEmployeeProfile = async (
  prisma,
  { companyId, employeeId, actorUserId, asOfDate },
) => {
  await assertProfileResolutionActor(prisma, {
    userId: actorUserId,
    companyId,
    employeeId,
  });

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, company: { isActive: true } },
    select: {
      id: true,
      companyId: true,
      person: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          user: { select: { id: true } },
        },
      },
      company: {
        select: { id: true, name: true },
      },
    },
  });

  if (!employee) {
    throw createError("کارمند در این شرکت پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
  }

  const primaryPosition = await resolvePrimaryPositionAssignment(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });
  const primaryJob = await resolvePrimaryJobAssignment(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });

  let positionJobRequirementStatus = "NOT_APPLICABLE";
  let positionJobRequirementValid = null;
  if (primaryPosition?.positionId && primaryJob?.jobId) {
    const overlap = assignmentOverlapWindow(
      toDateOnly(primaryPosition.startDate),
      primaryPosition.endDate ? toDateOnly(primaryPosition.endDate) : null,
      toDateOnly(primaryJob.startDate),
      primaryJob.endDate ? toDateOnly(primaryJob.endDate) : null,
    );
    const asOfIso = toDateOnly(asOfDate);
    if (
      overlap &&
      asOfIso >= overlap.effectiveFrom &&
      (!overlap.effectiveTo || asOfIso <= overlap.effectiveTo)
    ) {
      positionJobRequirementStatus = "VALID";
      positionJobRequirementValid = true;
    } else {
      positionJobRequirementStatus = "INVALID";
      positionJobRequirementValid = false;
    }
  }

  const workDepartmentId = primaryPosition
    ? resolveWorkDepartmentId(primaryPosition, primaryPosition.position)
  : null;

  let workDepartment = null;
  if (workDepartmentId) {
    workDepartment = await prisma.department.findFirst({
      where: { id: workDepartmentId, companyId, status: "ACTIVE" },
      select: { id: true, name: true, code: true },
    });
  }

  const context = {
    employeeId,
    companyId,
    asOfDate,
    company: employee.company,
    employee: {
      id: employee.id,
      firstName: employee.person?.firstName ?? null,
      lastName: employee.person?.lastName ?? null,
    },
    primaryPositionAssignment: primaryPosition
      ? {
          id: primaryPosition.id,
          positionId: primaryPosition.positionId,
          workDepartmentId: primaryPosition.workDepartmentId ?? null,
          assignmentType: primaryPosition.assignmentType,
          position: primaryPosition.position,
        }
      : null,
    primaryJobAssignment: primaryJob
      ? {
          id: primaryJob.id,
          jobId: primaryJob.jobId,
          job: primaryJob.job,
        }
      : null,
    workDepartmentId,
    workDepartment,
    positionJobRequirementValid,
    positionJobRequirementStatus,
    positionJobRequirementSnapshotPolicy:
      POSITION_JOB_REQUIREMENT_SNAPSHOT_POLICY[positionJobRequirementStatus],
  };

  const ownerContext = {
    companyId,
    employeeId,
    departmentId: workDepartmentId,
    positionId: primaryPosition?.positionId ?? null,
    jobId: primaryJob?.jobId ?? null,
  };

  const ownerDescriptors = buildOwnerDescriptors(ownerContext);
  const profileByScopeOwner = await loadProfilesEffectiveOnDate(
    prisma,
    ownerDescriptors,
    asOfDate,
  );

  const entityProfiles = ownerDescriptors
    .map((descriptor) => {
      const profile = profileByScopeOwner.get(
        `${descriptor.scope}:${descriptor.ownerId}`,
      );
      if (!profile) {
        return null;
      }
      return {
        scope: profile.scope,
        ownerId: descriptor.ownerId,
        profileId: profile.id,
        profileVersion: profile.version,
        status: profile.status,
      };
    })
    .filter(Boolean);

  const profileIds = entityProfiles.map((item) => item.profileId);
  const baseGoals = await loadActiveGoalDefinitions(prisma, companyId, profileIds);
  const { definitions: allGoals, alignmentEdges } = await expandGoalsWithAlignments(
    prisma,
    companyId,
    baseGoals,
  );

  const directGoalIds = new Set(baseGoals.map((item) => item.id));
  const alignmentTypeByGoalId = new Map();
  for (const edge of alignmentEdges) {
    if (directGoalIds.has(edge.fromDefinitionId) && !directGoalIds.has(edge.toDefinitionId)) {
      alignmentTypeByGoalId.set(edge.toDefinitionId, edge.alignmentType);
    }
    if (directGoalIds.has(edge.toDefinitionId) && !directGoalIds.has(edge.fromDefinitionId)) {
      alignmentTypeByGoalId.set(edge.fromDefinitionId, edge.alignmentType);
    }
  }

  const goals = allGoals.map((definition) =>
    mapGoalItem(
      definition,
      alignmentTypeByGoalId.get(definition.id) ?? "DIRECT",
    ),
  );

  const competencies = await buildEffectiveCompetenciesFromContext(prisma, {
    companyId,
    ownerDescriptors,
    asOfDate,
    positionId: context.primaryPositionAssignment?.positionId ?? null,
  });

  const employeeHumanInput = await loadHumanEmployeeInput(prisma, {
    companyId,
    employeeId,
    positionAssignmentId: primaryPosition?.id ?? null,
    jobAssignmentId: primaryJob?.id ?? null,
  });

  return {
    context,
    entityProfiles,
    goals,
    competencies,
    employeeHumanInput,
  };
};

const competencyKey = (competencyId, scope, ownerId) =>
  `${scope}:${ownerId}:${competencyId}`;

/**
 * Read-only diff: org/AI expected competencies (resolve) vs human profile entries — no mutation.
 */
export const compareEmployeeProfileOrgAlignment = async (
  prisma,
  { companyId, employeeId, actorUserId, asOfDate },
) => {
  const resolved = await resolveEmployeeProfile(prisma, {
    companyId,
    employeeId,
    actorUserId,
    asOfDate,
  });

  const orgByCompetency = new Map();
  for (const item of resolved.competencies ?? []) {
    const competencyId = item.data?.competencyId ?? item.competencyId;
    if (!competencyId) {
      continue;
    }
    const key = competencyKey(competencyId, item.scope, item.ownerId);
    if (!orgByCompetency.has(key)) {
      orgByCompetency.set(key, { ...item, competencyId });
    }
  }

  const humanCompetencyIds = new Set();
  for (const section of resolved.employeeHumanInput?.sections ?? []) {
    for (const entry of section.competencyEntries ?? []) {
      if (entry.competencyId) {
        humanCompetencyIds.add(entry.competencyId);
      }
    }
  }

  const orgCompetencyIds = new Set(
    [...orgByCompetency.values()].map(
      (row) => row.competencyId ?? row.data?.competencyId,
    ),
  );

  const onlyInOrg = [...orgCompetencyIds].filter((id) => !humanCompetencyIds.has(id));
  const onlyInHuman = [...humanCompetencyIds].filter((id) => !orgCompetencyIds.has(id));
  const inBoth = [...orgCompetencyIds].filter((id) => humanCompetencyIds.has(id));

  return {
    asOfDate: resolved.context?.asOfDate ?? asOfDate,
    employeeId,
    companyId,
    summary: {
      orgCompetencyCount: orgCompetencyIds.size,
      humanCompetencyCount: humanCompetencyIds.size,
      sharedCount: inBoth.length,
      onlyInOrgCount: onlyInOrg.length,
      onlyInHumanCount: onlyInHuman.length,
    },
    onlyInOrg: onlyInOrg.map((competencyId) => {
      const rows = [...orgByCompetency.values()].filter(
        (row) => (row.competencyId ?? row.data?.competencyId) === competencyId,
      );
      return { competencyId, orgExpectations: rows };
    }),
    onlyInHuman: onlyInHuman.map((competencyId) => ({ competencyId })),
    shared: inBoth.map((competencyId) => ({
      competencyId,
      orgExpectations: [...orgByCompetency.values()].filter(
        (row) => row.competencyId === competencyId,
      ),
      presentInHumanProfile: true,
    })),
    employeeHumanInput: resolved.employeeHumanInput,
    goalsCount: resolved.goals?.length ?? 0,
  };
};