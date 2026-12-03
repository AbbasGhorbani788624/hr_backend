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
  assertMutableEntityProfile,
  buildDefinitionSnapshot,
  wouldCreateAlignmentCycle,
} from "./goal-definition.validation.js";

const definitionSelect = {
  id: true,
  companyId: true,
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
  createdById: true,
  approvedById: true,
  approvedAt: true,
  createdAt: true,
  updatedAt: true,
};

const mapDefinition = (row) => ({
  ...row,
  targetValue: row.targetValue?.toString?.() ?? row.targetValue ?? null,
  weight: row.weight?.toString?.() ?? row.weight ?? null,
});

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
    select: definitionSelect,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });

  return rows.map(mapDefinition);
};

export const createGoalDefinition = async (
  prisma,
  {
    companyId,
    profileId,
    title,
    description,
    measurementMethod,
    targetValue,
    unit,
    weight,
    priority,
    sortOrder,
    source,
    createdById,
    actorUserId,
  },
) => {
  const profile = await getProfileForCompany(prisma, companyId, profileId);
  assertMutableEntityProfile(profile);
  assertHasPerformanceSection(profile);
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });

  const normalizedTitle = normalizeText(title);

  try {
    const created = await prisma.performanceGoalDefinition.create({
      data: {
        companyId,
        profileId,
        title: normalizedTitle,
        description: normalizeNullableText(description),
        measurementMethod: normalizeNullableText(measurementMethod),
        targetValue: targetValue ?? null,
        unit: normalizeNullableText(unit),
        weight: weight ?? null,
        priority: priority ?? null,
        sortOrder: sortOrder ?? 0,
        source,
        status: "DRAFT",
        createdById,
      },
      select: definitionSelect,
    });

    return mapDefinition(created);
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
  assertEditableGoalDefinition(existing);
  assertMutableEntityProfile(profile);
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    definition: existing,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });

  const data = {};

  if (hasOwn(patch, "title")) {
    data.title = normalizeText(patch.title);
  }
  if (hasOwn(patch, "description")) {
    data.description = normalizeNullableText(patch.description);
  }
  if (hasOwn(patch, "measurementMethod")) {
    data.measurementMethod = normalizeNullableText(patch.measurementMethod);
  }
  if (hasOwn(patch, "targetValue")) {
    data.targetValue = patch.targetValue ?? null;
  }
  if (hasOwn(patch, "unit")) {
    data.unit = normalizeNullableText(patch.unit);
  }
  if (hasOwn(patch, "weight")) {
    data.weight = patch.weight ?? null;
  }
  if (hasOwn(patch, "priority")) {
    data.priority = patch.priority ?? null;
  }
  if (hasOwn(patch, "sortOrder")) {
    data.sortOrder = patch.sortOrder;
  }
  if (hasOwn(patch, "source")) {
    data.source = patch.source;
  }

  if (Object.keys(data).length === 0) {
    throw createError("حداقل یک فیلد برای ویرایش لازم است", 400, "EMPTY_PATCH");
  }

  try {
    const updated = await prisma.performanceGoalDefinition.update({
      where: { id: existing.id },
      data,
      select: definitionSelect,
    });

    return mapDefinition(updated);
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
  assertEditableGoalDefinition(existing);
  assertMutableEntityProfile(profile);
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
  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    definition: existing,
    action: GOAL_DEFINITION_ACTIONS.APPROVE,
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