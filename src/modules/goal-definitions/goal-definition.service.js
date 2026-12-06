import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";
import {
  GOAL_DEFINITION_ACTIONS,
  assertGoalDefinitionActor,
  assertHasPerformanceSection,
  profileSelectForAuth,
} from "./goal-definition.authorization.js";
import {
  assertApprovableEntityProfile,
  assertDistinctAlignmentEnds,
  assertEditableGoalDefinition,
  assertLinkableDefinition,
  assertManagerOwnedGoalProfile,
  assertMutableEntityProfile,
  buildDefinitionSnapshot,
  wouldCreateAlignmentCycle,
} from "./goal-definition.validation.js";
import {
  mergeForValidation,
  validateGoalDefinitionPayload,
  validateLegacyGoalDefinitionPayload,
} from "./goal-definition.payload.js";

const qualitativeSelect = {
  orderBy: { sortOrder: "asc" },
  select: {
    id: true,
    title: true,
    description: true,
    achievementLevel: true,
    sortOrder: true,
  },
};

const definitionSelect = {
  id: true,
  companyId: true,
  profileId: true,
  title: true,
  description: true,
  kpi: true,
  measurementMethod: true,
  measurementType: true,
  baselineValue: true,
  targetValue: true,
  measurementDirection: true,
  unit: true,
  weight: true,
  priority: true,
  sortOrder: true,
  dataSource: true,
  dataSourceOther: true,
  validFrom: true,
  validTo: true,
  measurementFrequency: true,
  source: true,
  status: true,
  createdById: true,
  approvedById: true,
  approvedAt: true,
  createdAt: true,
  updatedAt: true,
  qualitativeCriteria: qualitativeSelect,
};

const definitionListSelect = {
  ...definitionSelect,
  qualitativeCriteria: qualitativeSelect,
};

const mapDefinition = (row) => ({
  ...row,
  baselineValue: row.baselineValue?.toString?.() ?? row.baselineValue ?? null,
  targetValue: row.targetValue?.toString?.() ?? row.targetValue ?? null,
  weight: row.weight?.toString?.() ?? row.weight ?? null,
  validFrom: row.validFrom ? row.validFrom.toISOString().slice(0, 10) : null,
  validTo: row.validTo ? row.validTo.toISOString().slice(0, 10) : null,
  qualitativeCriteria: row.qualitativeCriteria ?? [],
});

const assertActiveWeightBudget = async (
  tx,
  { companyId, profileId, validFrom, validTo, weight, excludeId = null },
) => {
  if (!validFrom || !validTo || weight == null) {
    return;
  }

  const overlapping = await tx.performanceGoalDefinition.findMany({
    where: {
      companyId,
      profileId,
      status: "ACTIVE",
      ...(excludeId ? { id: { not: excludeId } } : {}),
      validFrom: { lte: new Date(validTo) },
      validTo: { gte: new Date(validFrom) },
    },
    select: { weight: true },
  });

  const total =
    overlapping.reduce((sum, row) => sum + Number(row.weight ?? 0), 0) +
    Number(weight);

  if (total > 100) {
    throw createError(
      `مجموع وزن اهداف فعال در این بازه (${total}٪) از ۱۰۰٪ بیشتر است`,
      400,
      "GOAL_WEIGHT_SUM_EXCEEDED",
    );
  }
};

const replaceQualitativeCriteria = async (
  tx,
  { companyId, definitionId, criteria },
) => {
  await tx.performanceGoalDefinitionQualitativeCriterion.deleteMany({
    where: { companyId, definitionId },
  });

  if (!criteria?.length) {
    return;
  }

  await tx.performanceGoalDefinitionQualitativeCriterion.createMany({
    data: criteria.map((row) => ({
      companyId,
      definitionId,
      title: row.title,
      description: row.description,
      achievementLevel: row.achievementLevel,
      sortOrder: row.sortOrder ?? 0,
    })),
  });
};

const throwDefinitionDbError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "این ارتباط یا تعریف هدف از قبل ثبت شده است",
      409,
      "GOAL_DEFINITION_CONFLICT",
    );
  }

  if (error?.code === "P2003") {
    throw createError("ارجاع نامعتبر است", 400, "GOAL_DEFINITION_INVALID_REFERENCE");
  }

  if (error?.code === "P2025") {
    throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }

  throw error;
};

const getProfileForCompany = (tx, companyId, profileId) =>
  tx.entityProfile.findFirst({
    where: { id: profileId, companyId },
    select: profileSelectForAuth,
  });

const getDefinitionForCompany = (tx, companyId, id) =>
  tx.performanceGoalDefinition.findFirst({
    where: { id, companyId },
    select: definitionSelect,
  });

const loadDefinitionWithProfile = async (tx, companyId, definitionId) => {
  const definition = await getDefinitionForCompany(tx, companyId, definitionId);
  if (!definition) {
    return null;
  }
  const profile = await getProfileForCompany(tx, companyId, definition.profileId);
  return { definition, profile };
};

export const listGoalDefinitions = async (
  prisma,
  { companyId, profileId, actorUserId },
) => {
  const profile = await getProfileForCompany(prisma, companyId, profileId);
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.READ,
  });

  const rows = await prisma.performanceGoalDefinition.findMany({
    where: { companyId, profileId },
    select: definitionListSelect,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });

  return rows.map(mapDefinition);
};

export const createGoalDefinition = async (
  prisma,
  { companyId, profileId, createdById, actorUserId, ...raw },
) => {
  const isStructured = Boolean(raw.measurementType || raw.kpi);
  const validated = isStructured
    ? validateGoalDefinitionPayload({
        ...raw,
        source: raw.source ?? "MANAGER",
      })
    : validateLegacyGoalDefinitionPayload(raw);
  const initialStatus = validated.initialStatus ?? "DRAFT";

  const profile = await getProfileForCompany(prisma, companyId, profileId);
  assertMutableEntityProfile(profile, {
    allowActiveProfile: initialStatus === "ACTIVE",
  });
  assertManagerOwnedGoalProfile(profile);
  assertHasPerformanceSection(profile);
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });

  if (initialStatus === "ACTIVE" && isStructured) {
    await assertActiveWeightBudget(prisma, {
      companyId,
      profileId,
      validFrom: validated.validFrom,
      validTo: validated.validTo,
      weight: validated.weight,
    });
  }

  const {
    qualitativeCriteria,
    initialStatus: _status,
    ...data
  } = validated;
  const now = new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.performanceGoalDefinition.create({
        data: {
          companyId,
          profileId,
          title: data.title,
          description: data.description,
          kpi: data.kpi ?? null,
          measurementMethod: data.measurementMethod ?? null,
          measurementType: data.measurementType ?? null,
          baselineValue: data.baselineValue ?? null,
          targetValue: data.targetValue ?? null,
          measurementDirection: data.measurementDirection ?? null,
          unit: data.unit ?? null,
          weight: data.weight ?? null,
          priority: data.priority ?? null,
          sortOrder: data.sortOrder ?? 0,
          dataSource: data.dataSource ?? null,
          dataSourceOther: data.dataSourceOther ?? null,
          validFrom: data.validFrom ? new Date(data.validFrom) : null,
          validTo: data.validTo ? new Date(data.validTo) : null,
          measurementFrequency: data.measurementFrequency ?? null,
          source: data.source ?? "MANAGER",
          status: initialStatus,
          createdById,
          approvedById: initialStatus === "ACTIVE" ? createdById : null,
          approvedAt: initialStatus === "ACTIVE" ? now : null,
        },
        select: definitionSelect,
      });

      if (qualitativeCriteria?.length) {
        await replaceQualitativeCriteria(tx, {
          companyId,
          definitionId: created.id,
          criteria: qualitativeCriteria,
        });
      }

      const withCriteria = await tx.performanceGoalDefinition.findFirst({
        where: { id: created.id, companyId },
        select: definitionSelect,
      });

      return mapDefinition(withCriteria);
    });
  } catch (error) {
    throwDefinitionDbError(error);
  }
};

export const getGoalDefinition = async (
  prisma,
  { companyId, id, actorUserId },
) => {
  const loaded = await loadDefinitionWithProfile(prisma, companyId, id);
  if (!loaded?.definition) {
    throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile: loaded.profile,
    definition: loaded.definition,
    action: GOAL_DEFINITION_ACTIONS.READ,
  });

  return mapDefinition(loaded.definition);
};

export const updateGoalDefinition = async (
  prisma,
  { companyId, id, patch, actorUserId },
) => {
  const loaded = await loadDefinitionWithProfile(prisma, companyId, id);
  if (!loaded?.definition) {
    throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }

  const { definition: existing, profile } = loaded;
  const allowActive =
    existing.status === "ACTIVE" && profile.status === "ACTIVE";
  assertEditableGoalDefinition(existing, { allowActiveDefinition: allowActive });
  assertMutableEntityProfile(profile, { allowActiveProfile: allowActive });
  assertManagerOwnedGoalProfile(profile);
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    definition: existing,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });

  const isStructured = Boolean(
    patch.measurementType || patch.kpi || existing.measurementType || existing.kpi,
  );

  let validated;
  if (isStructured) {
    const merged = mergeForValidation(
      {
        title: existing.title,
        description: existing.description,
        kpi: existing.kpi,
        measurementType: existing.measurementType,
        unit: existing.unit,
        baselineValue: existing.baselineValue,
        targetValue: existing.targetValue,
        measurementDirection: existing.measurementDirection,
        weight: existing.weight,
        validFrom: existing.validFrom?.toISOString?.().slice(0, 10),
        validTo: existing.validTo?.toISOString?.().slice(0, 10),
        measurementFrequency: existing.measurementFrequency,
        dataSource: existing.dataSource,
        dataSourceOther: existing.dataSourceOther,
        qualitativeCriteria: (existing.qualitativeCriteria ?? []).map((row) => ({
          title: row.title,
          description: row.description,
          achievementLevel: row.achievementLevel,
          sortOrder: row.sortOrder,
        })),
      },
      patch,
    );
    validated = validateGoalDefinitionPayload(merged, {
      patchKeys: Object.keys(patch),
    });
  } else {
    validated = validateLegacyGoalDefinitionPayload({
      ...existing,
      ...patch,
      title: patch.title ?? existing.title,
    });
  }

  if (
    existing.status === "ACTIVE" &&
    isStructured &&
    validated.validFrom &&
    validated.validTo &&
    validated.weight != null
  ) {
    await assertActiveWeightBudget(prisma, {
      companyId,
      profileId: existing.profileId,
      validFrom: validated.validFrom,
      validTo: validated.validTo,
      weight: validated.weight,
      excludeId: existing.id,
    });
  }

  const qualitativeCriteria = validated.qualitativeCriteria;

  try {
    return await prisma.$transaction(async (tx) => {
      if (isStructured) {
        const { qualitativeCriteria: _qc, initialStatus: _s, ...data } = validated;
        await tx.performanceGoalDefinition.update({
          where: { id: existing.id },
          data: {
            title: data.title,
            description: data.description,
            kpi: data.kpi,
            measurementMethod: hasOwn(patch, "measurementMethod")
              ? data.measurementMethod
              : undefined,
            measurementType: data.measurementType,
            baselineValue: data.baselineValue,
            targetValue: data.targetValue,
            measurementDirection: data.measurementDirection,
            unit: data.unit,
            weight: data.weight,
            priority: hasOwn(patch, "priority") ? data.priority : undefined,
            sortOrder: hasOwn(patch, "sortOrder") ? data.sortOrder : undefined,
            dataSource: data.dataSource,
            dataSourceOther: data.dataSourceOther,
            validFrom: data.validFrom ? new Date(data.validFrom) : null,
            validTo: data.validTo ? new Date(data.validTo) : null,
            measurementFrequency: data.measurementFrequency,
          },
        });

        if (hasOwn(patch, "qualitativeCriteria")) {
          await replaceQualitativeCriteria(tx, {
            companyId,
            definitionId: existing.id,
            criteria: qualitativeCriteria,
          });
        }
      } else {
        await tx.performanceGoalDefinition.update({
          where: { id: existing.id },
          data: {
            title: validated.title,
            description: validated.description,
            measurementMethod: validated.measurementMethod,
            targetValue: validated.targetValue,
            unit: validated.unit,
            weight: validated.weight,
            priority: hasOwn(patch, "priority") ? validated.priority : undefined,
            sortOrder: hasOwn(patch, "sortOrder") ? validated.sortOrder : undefined,
          },
        });
      }

      const updated = await tx.performanceGoalDefinition.findFirst({
        where: { id: existing.id, companyId },
        select: definitionSelect,
      });

      return mapDefinition(updated);
    });
  } catch (error) {
    throwDefinitionDbError(error);
  }
};

export const deleteGoalDefinition = async (
  prisma,
  { companyId, id, actorUserId },
) => {
  const loaded = await loadDefinitionWithProfile(prisma, companyId, id);
  if (!loaded?.definition) {
    throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }

  const { definition: existing, profile } = loaded;
  const allowActive =
    existing.status === "ACTIVE" && profile.status === "ACTIVE";
  assertEditableGoalDefinition(existing, { allowActiveDefinition: allowActive });
  assertMutableEntityProfile(profile, { allowActiveProfile: allowActive });
  assertManagerOwnedGoalProfile(profile);
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    definition: existing,
    action: GOAL_DEFINITION_ACTIONS.DELETE,
  });

  const [alignmentCount, operationalCount] = await Promise.all([
    prisma.goalAlignment.count({
      where: {
        companyId,
        OR: [{ fromDefinitionId: id }, { toDefinitionId: id }],
      },
    }),
    prisma.performanceGoal.count({
      where: { companyId, goalDefinitionId: id },
    }),
  ]);

  if (alignmentCount > 0 || operationalCount > 0) {
    throw createError(
      "تعریف هدف دارای ارتباط یا هدف اجرایی است و حذف آن مجاز نیست",
      409,
      "GOAL_DEFINITION_IN_USE",
    );
  }

  try {
    await prisma.performanceGoalDefinition.delete({
      where: { id },
    });
    return { id };
  } catch (error) {
    throwDefinitionDbError(error);
  }
};

export const approveGoalDefinition = async (
  prisma,
  { companyId, id, approvedById, actorUserId },
) => {
  const loaded = await loadDefinitionWithProfile(prisma, companyId, id);
  if (!loaded?.definition) {
    throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }

  const { definition: existing, profile } = loaded;
  assertEditableGoalDefinition(existing);
  assertApprovableEntityProfile(profile);
  assertManagerOwnedGoalProfile(profile);
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    definition: existing,
    action: GOAL_DEFINITION_ACTIONS.APPROVE,
  });

  await assertActiveWeightBudget(prisma, {
    companyId,
    profileId: existing.profileId,
    validFrom: existing.validFrom?.toISOString?.().slice(0, 10),
    validTo: existing.validTo?.toISOString?.().slice(0, 10),
    weight: existing.weight,
    excludeId: existing.id,
  });

  try {
    const updated = await prisma.performanceGoalDefinition.update({
      where: { id },
      data: {
        status: "ACTIVE",
        approvedById,
        approvedAt: new Date(),
      },
      select: definitionSelect,
    });

    return mapDefinition(updated);
  } catch (error) {
    throwDefinitionDbError(error);
  }
};

export const listAlignmentsForDefinition = async (
  prisma,
  { companyId, id, actorUserId },
) => {
  const loaded = await loadDefinitionWithProfile(prisma, companyId, id);
  if (!loaded?.definition) {
    throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile: loaded.profile,
    action: GOAL_DEFINITION_ACTIONS.READ,
  });

  return prisma.goalAlignment.findMany({
    where: {
      companyId,
      OR: [{ fromDefinitionId: id }, { toDefinitionId: id }],
    },
    orderBy: { createdAt: "asc" },
  });
};

export const createGoalAlignment = async (
  prisma,
  {
    companyId,
    fromDefinitionId,
    toDefinitionId,
    alignmentType,
    createdById,
    actorUserId,
  },
) => {
  assertDistinctAlignmentEnds(fromDefinitionId, toDefinitionId);

  const [fromLoaded, toLoaded] = await Promise.all([
    loadDefinitionWithProfile(prisma, companyId, fromDefinitionId),
    loadDefinitionWithProfile(prisma, companyId, toDefinitionId),
  ]);

  if (!fromLoaded?.definition || !toLoaded?.definition) {
    throw createError("یکی از تعاریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }
  assertManagerOwnedGoalProfile(fromLoaded.profile);
  assertManagerOwnedGoalProfile(toLoaded.profile);

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile: fromLoaded.profile,
    action: GOAL_DEFINITION_ACTIONS.ALIGNMENT_WRITE,
  });
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile: toLoaded.profile,
    action: GOAL_DEFINITION_ACTIONS.ALIGNMENT_WRITE,
  });

  const edges = await prisma.goalAlignment.findMany({
    where: { companyId },
    select: { fromDefinitionId: true, toDefinitionId: true },
  });

  if (wouldCreateAlignmentCycle(edges, fromDefinitionId, toDefinitionId)) {
    throw createError(
      "این ارتباط باعث ایجاد حلقه بین اهداف می‌شود",
      400,
      "GOAL_ALIGNMENT_CYCLE",
    );
  }

  try {
    return await prisma.goalAlignment.create({
      data: {
        companyId,
        fromDefinitionId,
        toDefinitionId,
        alignmentType,
        createdById,
      },
    });
  } catch (error) {
    throwDefinitionDbError(error);
  }
};

export const deleteGoalAlignment = async (
  prisma,
  { companyId, id, actorUserId },
) => {
  const existing = await prisma.goalAlignment.findFirst({
    where: { id, companyId },
  });

  if (!existing) {
    throw createError("ارتباط هدف پیدا نشد", 404, "GOAL_ALIGNMENT_NOT_FOUND");
  }

  const fromDefinition = await getDefinitionForCompany(
    prisma,
    companyId,
    existing.fromDefinitionId,
  );
  const profile = fromDefinition
    ? await getProfileForCompany(prisma, companyId, fromDefinition.profileId)
    : null;

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.ALIGNMENT_WRITE,
  });

  try {
    await prisma.goalAlignment.delete({ where: { id } });
    return { id };
  } catch (error) {
    throwDefinitionDbError(error);
  }
};

export const linkOperationalGoalToDefinition = async (
  prisma,
  { companyId, performanceGoalId, goalDefinitionId, actorUserId },
) => {
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile: { companyId },
    action: GOAL_DEFINITION_ACTIONS.LINK_OPERATIONAL,
  });

  const goal = await prisma.performanceGoal.findFirst({
    where: { id: performanceGoalId, companyId },
  });

  if (!goal) {
    throw createError("هدف عملکردی پیدا نشد", 404, "PERFORMANCE_GOAL_NOT_FOUND");
  }

  let definition = null;
  let profile = null;

  if (goalDefinitionId) {
    definition = await getDefinitionForCompany(prisma, companyId, goalDefinitionId);
    if (!definition) {
      throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
    }
    profile = await getProfileForCompany(prisma, companyId, definition.profileId);
    assertLinkableDefinition(definition, profile);
  }

  const definitionSnapshot = definition
    ? buildDefinitionSnapshot(definition)
    : null;

  try {
    const updated = await prisma.performanceGoal.update({
      where: { id: goal.id },
      data: {
        goalDefinitionId: goalDefinitionId ?? null,
        definitionSnapshot,
      },
      select: {
        id: true,
        companyId: true,
        goalDefinitionId: true,
        definitionSnapshot: true,
      },
    });

    return updated;
  } catch (error) {
    throwDefinitionDbError(error);
  }
};