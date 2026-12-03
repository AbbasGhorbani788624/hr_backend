import { effectiveCompetencyLineWhere } from "../entity-profile/competency-profile.service.js";
import { getJunctionConfig } from "../entity-profile/competency-profile.junction.js";
import { collectDepartmentSubtreeIds } from "../departments/department-tree.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { mergeCompetencyContributions } from "./competency-merge.js";
import { createError } from "../../errors/error.js";
import { buildOwnerDescriptors } from "../profile-resolution/profile-resolution.shared.js";

const lineSelect = (scope) => {
  const base = {
    id: true,
    competencyId: true,
    source: true,
    status: true,
    profileId: true,
    competency: { select: { id: true, name: true, code: true } },
    profile: {
      select: {
        id: true,
        version: true,
        status: true,
        scope: true,
        departmentId: true,
        positionId: true,
        jobId: true,
      },
    },
  };
  if (scope === "JOB" || scope === "POSITION") {
    return {
      ...base,
      requiredLevelId: true,
      requiredLevel: { select: { id: true, level: true } },
      weight: true,
      importance: true,
    };
  }
  return {
    ...base,
    expectedLevelId: true,
    expectedLevel: { select: { id: true, level: true } },
  };
};

export const isPropagationEffectiveOnDate = (propagation, asOfDate) => {
  if (propagation.status !== "ACTIVE") {
    return false;
  }
  const asOf = toDateOnly(asOfDate);
  if (propagation.effectiveFrom && toDateOnly(propagation.effectiveFrom) > asOf) {
    return false;
  }
  if (propagation.effectiveTo && toDateOnly(propagation.effectiveTo) < asOf) {
    return false;
  }
  return true;
};

export const positionMatchesPropagation = async (
  prisma,
  propagation,
  position,
) => {
  if (!position?.departmentId) {
    return false;
  }
  if (propagation.scopeMode === "SELECTED_POSITIONS") {
    const targets = propagation.positionTargets ?? [];
    return targets.some((target) => target.positionId === position.id);
  }
  if (propagation.scopeMode === "DIRECT_POSITIONS") {
    return position.departmentId === propagation.departmentId;
  }
  const subtree = await collectDepartmentSubtreeIds(
    prisma,
    propagation.companyId,
    propagation.departmentId,
  );
  return subtree.has(position.departmentId);
};

const toContribution = (line, scope, ownerId, relationshipType, propagationId) => {
  const levelId = line.requiredLevelId ?? line.expectedLevelId ?? null;
  const levelRank =
    line.requiredLevel?.level ?? line.expectedLevel?.level ?? 0;

  return {
    lineId: line.id,
    competencyId: line.competencyId,
    competencyName: line.competency?.name ?? null,
    competencyCode: line.competency?.code ?? null,
    levelId,
    levelRank,
    source: line.source,
    scope,
    ownerId,
    profileId: line.profile?.id ?? line.profileId ?? null,
    profileVersion: line.profile?.version ?? null,
    relationshipType,
    propagationId,
    sourceEntity: scope,
    sourceEntityId: ownerId,
    importance: line.importance ?? null,
    weight: line.weight?.toString?.() ?? line.weight ?? null,
  };
};

const loadDirectContributions = async (
  prisma,
  companyId,
  descriptors,
) => {
  const contributions = [];

  await Promise.all(
    descriptors.map(async (descriptor) => {
      const config = getJunctionConfig(descriptor.scope);
      const ownerWhere =
        descriptor.scope === "COMPANY"
          ? { companyId }
          : descriptor.scope === "DEPARTMENT"
            ? { companyId, departmentId: descriptor.ownerId }
            : descriptor.scope === "POSITION"
              ? { companyId, positionId: descriptor.ownerId }
              : descriptor.scope === "JOB"
                ? { companyId, jobId: descriptor.ownerId }
                : { companyId, employeeId: descriptor.ownerId };

      const delegate = prisma[config.delegate];
      const lines = await delegate.findMany({
        where: effectiveCompetencyLineWhere(ownerWhere),
        select: lineSelect(descriptor.scope),
        orderBy: [{ competencyId: "asc" }, { id: "asc" }],
      });

      for (const line of lines) {
        if (line.status !== "ACTIVE") {
          continue;
        }
        if (
          line.profile &&
          line.profile.status !== "ACTIVE" &&
          line.profile.status !== "SUPERSEDED"
        ) {
          continue;
        }
        const relationshipType =
          descriptor.scope === "COMPANY" ? "INHERITED" : "DIRECT";
        contributions.push(
          toContribution(line, descriptor.scope, descriptor.ownerId, relationshipType, null),
        );
      }
    }),
  );

  return contributions;
};

const loadPropagatedDepartmentContributions = async (
  prisma,
  companyId,
  position,
  asOfDate,
) => {
  if (!position?.id) {
    return [];
  }

  const propagations = await prisma.departmentCompetencyPropagation.findMany({
    where: { companyId, status: "ACTIVE" },
    include: {
      positionTargets: { select: { positionId: true } },
      sourceProfile: {
        select: {
          id: true,
          version: true,
          scope: true,
          departmentId: true,
          status: true,
        },
      },
    },
  });

  const contributions = [];
  for (const propagation of propagations) {
    if (!isPropagationEffectiveOnDate(propagation, asOfDate)) {
      continue;
    }
    if (
      propagation.sourceProfile.scope !== "DEPARTMENT" ||
      propagation.sourceProfile.departmentId !== propagation.departmentId
    ) {
      continue;
    }
    if (
      propagation.sourceProfile.status !== "ACTIVE" &&
      propagation.sourceProfile.status !== "SUPERSEDED"
    ) {
      continue;
    }

    const matches = await positionMatchesPropagation(prisma, propagation, position);
    if (!matches) {
      continue;
    }

    const lines = await prisma.departmentCompetency.findMany({
      where: effectiveCompetencyLineWhere({
        companyId,
        departmentId: propagation.departmentId,
        profileId: propagation.sourceProfileId,
      }),
      select: lineSelect("DEPARTMENT"),
      orderBy: [{ competencyId: "asc" }, { id: "asc" }],
    });

    for (const line of lines) {
      contributions.push(
        toContribution(
          line,
          "DEPARTMENT",
          propagation.departmentId,
          "INHERITED",
          propagation.id,
        ),
      );
    }
  }

  return contributions;
};

export const buildEffectiveCompetenciesFromContext = async (
  prisma,
  { companyId, ownerDescriptors, asOfDate, positionId },
) => {
  const direct = await loadDirectContributions(prisma, companyId, ownerDescriptors);

  let propagated = [];
  if (positionId) {
    const position = await prisma.position.findFirst({
      where: { id: positionId, companyId, status: "ACTIVE" },
      select: { id: true, departmentId: true },
    });
    propagated = await loadPropagatedDepartmentContributions(
      prisma,
      companyId,
      position,
      asOfDate,
    );
  }

  return mergeCompetencyContributions([...direct, ...propagated]);
};

export const resolvePositionEffectiveCompetencies = async (
  prisma,
  { companyId, positionId, actorUserId, asOfDate },
) => {
  const position = await prisma.position.findFirst({
    where: { id: positionId, companyId, status: "ACTIVE" },
    select: { id: true, departmentId: true, title: true, positionCode: true },
  });
  if (!position) {
    throw createError("پست پیدا نشد", 404, "POSITION_NOT_FOUND");
  }

  const ownerDescriptors = buildOwnerDescriptors({
    companyId,
    positionId,
    departmentId: null,
    jobId: null,
    employeeId: null,
    workDepartmentId: null,
  });

  const competencies = await buildEffectiveCompetenciesFromContext(prisma, {
    companyId,
    ownerDescriptors,
    asOfDate,
    positionId,
  });

  return {
    asOfDate,
    positionId,
    position,
    competencies,
  };
};

export const listPositionIdsForPropagationScope = async (
  prisma,
  companyId,
  departmentId,
  scopeMode,
  selectedPositionIds = [],
) => {
  if (scopeMode === "SELECTED_POSITIONS") {
    return selectedPositionIds;
  }

  const positions = await prisma.position.findMany({
    where: { companyId, status: "ACTIVE", departmentId: { not: null } },
    select: { id: true, departmentId: true },
  });

  if (scopeMode === "DIRECT_POSITIONS") {
    return positions
      .filter((row) => row.departmentId === departmentId)
      .map((row) => row.id);
  }

  const subtree = await collectDepartmentSubtreeIds(prisma, companyId, departmentId);
  return positions
    .filter((row) => subtree.has(row.departmentId))
    .map((row) => row.id);
};