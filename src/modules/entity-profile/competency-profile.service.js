import { createError } from "../../errors/error.js";
import {
  GOAL_DEFINITION_ACTIONS,
  assertGoalDefinitionActor,
  profileSelectForAuth,
} from "../goal-definitions/goal-definition.authorization.js";
import { createDraftEntityProfileTx } from "./entity-profile.service.js";
import {
  getJunctionConfig,
  ownerFromProfile,
  ownerWhereFromProfile,
} from "./competency-profile.junction.js";
import {
  assertApplyableCompetencyProfile,
  assertCompetencyProfileWritable,
  assertCompetencySectionDraft,
} from "./competency-profile.validation.js";

const editableProfileStatuses = ["DRAFT", "PENDING_APPROVAL"];

const assertManagerCompetencyProfile = (profile) => {
  if (profile.contentSource !== "MANAGER") {
    throw createError(
      "تغییر شایستگی‌های تولیدشده توسط هوش مصنوعی مجاز نیست",
      403,
      "COMPETENCY_SOURCE_MUTATION_FORBIDDEN",
    );
  }
};

export const effectiveCompetencyLineWhere = (baseOwnerWhere) => ({
  ...baseOwnerWhere,
  status: "ACTIVE",
  OR: [{ profileId: null }, { profile: { contentSource: { in: ["MANAGER", "AI"] } } }],
});

const profileInclude = {
  sections: true,
};

const loadProfile = async (tx, companyId, profileId) =>
  tx.entityProfile.findFirst({
    where: { id: profileId, companyId },
    include: profileInclude,
  });

export const findOrCreateDraftCompetencyProfile = async (
  tx,
  { companyId, scope, owner, createdById },
) => {
  const ownerWhere = {
    companyId,
    scope,
    departmentId: owner.departmentId ?? null,
    positionId: owner.positionId ?? null,
    jobId: owner.jobId ?? null,
    employeeId: owner.employeeId ?? null,
  };

  const existingDraft = await tx.entityProfile.findFirst({
    where: {
      ...ownerWhere,
      contentSource: "MANAGER",
      status: { in: editableProfileStatuses },
    },
    orderBy: { version: "desc" },
    include: profileInclude,
  });

  if (existingDraft) {
    return existingDraft;
  }

  const agg = await tx.entityProfile.aggregate({
    where: { ...ownerWhere, contentSource: "MANAGER" },
    _max: { version: true },
  });
  const version = (agg._max.version ?? 0) + 1;

  return createDraftEntityProfileTx(tx, {
    companyId,
    scope,
    owner,
    contentSource: "MANAGER",
    createdById,
    version,
  });
};

export const replaceDraftJunctionLines = async (
  tx,
  {
    companyId,
    profile,
    lines,
    source = "MANAGER",
    aiRunId = null,
    extraLineFields = (item) => ({}),
  },
) => {
  assertCompetencyProfileWritable(profile);
  assertCompetencySectionDraft(profile.sections);

  const config = getJunctionConfig(profile.scope);
  const delegate = tx[config.delegate];
  const ownerWhere = ownerWhereFromProfile(profile);

  await delegate.deleteMany({
    where: {
      ...ownerWhere,
      profileId: profile.id,
      source,
      status: { in: ["DRAFT", "PENDING_APPROVAL"] },
    },
  });

  if (lines.length === 0) {
    return [];
  }

  const competencyIds = lines.map((item) => item.competencyId);
  if (new Set(competencyIds).size !== competencyIds.length) {
    throw createError(
      "هر شایستگی در یک نسخه فقط یک‌بار می‌تواند ثبت شود",
      409,
      "DUPLICATE_COMPETENCY_IN_PROFILE",
    );
  }

  const data = lines.map((item) => ({
    companyId,
    ...ownerWhere,
    competencyId: item.competencyId,
    [config.levelField]: item[config.levelField] ?? item.requiredLevelId ?? item.expectedLevelId,
    profileId: profile.id,
    source,
    status: "DRAFT",
    aiRunId,
    ...extraLineFields(item),
  }));

  await delegate.createMany({ data });

  return delegate.findMany({
    where: {
      companyId,
      profileId: profile.id,
      source,
    },
    orderBy: [{ competencyId: "asc" }, { id: "asc" }],
  });
};

const supersedeActiveOwnerLines = async (tx, profile, source) => {
  const config = getJunctionConfig(profile.scope);
  const ownerWhere = ownerWhereFromProfile(profile);
  await tx[config.delegate].updateMany({
    where: {
      ...ownerWhere,
      source,
      status: "ACTIVE",
    },
    data: {
      status: "SUPERSEDED",
    },
  });
};

const promoteDraftLines = async (tx, profile, source) => {
  const config = getJunctionConfig(profile.scope);
  await tx[config.delegate].updateMany({
    where: {
      companyId: profile.companyId,
      profileId: profile.id,
      source,
      status: { in: ["DRAFT", "PENDING_APPROVAL"] },
    },
    data: {
      status: "ACTIVE",
    },
  });
};

export const applyCompetencyProfileTx = async (
  tx,
  {
    companyId,
    profileId,
    approvedById,
    aiRunId = null,
    actorUserId,
    skipAuth = false,
  },
) => {
    const profile = await loadProfile(tx, companyId, profileId);
    if (!profile) {
      throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
    }

    if (!skipAuth) {
      await assertGoalDefinitionActor(tx, {
        userId: actorUserId,
        companyId,
        profile,
        action: GOAL_DEFINITION_ACTIONS.APPROVE,
      });
    }

    assertApplyableCompetencyProfile(profile);
    assertCompetencySectionDraft(profile.sections);

    const source = profile.contentSource;
    if (!["MANAGER", "AI"].includes(source)) {
      throw createError(
        "منبع نسخه شایستگی نامعتبر است",
        409,
        "INVALID_COMPETENCY_PROFILE_SOURCE",
      );
    }

    if (source === "AI" && !aiRunId) {
      throw createError(
        "اعمال نسخه هوش مصنوعی فقط از طریق اجرای تأییدشده AI مجاز است",
        403,
        "AI_PROFILE_APPLY_REQUIRES_AI_RUN",
      );
    }

    if (aiRunId) {
      const run = await tx.aiRun.findFirst({
        where: {
          id: aiRunId,
          companyId,
          scope: profile.scope,
          departmentId: profile.departmentId,
          positionId: profile.positionId,
          jobId: profile.jobId,
          employeeId: profile.employeeId,
          targetSection: "COMPETENCY",
        },
      });
      if (!run) {
        throw createError("اجرای AI پیدا نشد", 404, "AI_RUN_NOT_FOUND");
      }
      if (run.status !== "APPROVED") {
        throw createError(
          "اجرای AI باید پیش از اعمال تأیید شده باشد",
          409,
          "AI_RUN_NOT_APPROVED",
        );
      }
      if (run.entityProfileId && run.entityProfileId !== profile.id) {
        throw createError(
          "اجرای AI به نسخه دیگری از پروفایل متصل است",
          409,
          "AI_RUN_PROFILE_MISMATCH",
        );
      }
    }

    if (source === "MANAGER" && aiRunId) {
      throw createError(
        "نسخه مدیر نمی‌تواند به اجرای هوش مصنوعی متصل باشد",
        409,
        "MANAGER_COMPETENCY_AI_RUN_FORBIDDEN",
      );
    }

    if (source === "AI" && !skipAuth) {
      throw createError(
        "اعمال خروجی AI از مسیر مدیریتی مجاز نیست",
        403,
        "AI_PROFILE_APPLY_FORBIDDEN",
      );
    }

    await tx.entityProfile.updateMany({
      where: {
        companyId,
        scope: profile.scope,
        departmentId: profile.departmentId,
        positionId: profile.positionId,
        jobId: profile.jobId,
        employeeId: profile.employeeId,
        status: "ACTIVE",
        id: { not: profile.id },
        contentSource: source,
      },
      data: {
        status: "SUPERSEDED",
      },
    });

    const now = new Date();
    const activated = await tx.entityProfile.update({
      where: { id: profile.id },
      data: {
        status: "ACTIVE",
        approvedById,
        approvedAt: now,
        activatedAt: now,
      },
      include: profileInclude,
    });

    await tx.entityProfileSection.updateMany({
      where: {
        companyId,
        profileId: profile.id,
        sectionType: "COMPETENCY",
        status: { not: "ACTIVE" },
      },
      data: {
        status: "ACTIVE",
      },
    });

    await supersedeActiveOwnerLines(tx, profile, source);
    await promoteDraftLines(tx, profile, source);

    if (aiRunId) {
      await tx.aiRun.update({
        where: { id: aiRunId },
        data: {
          status: "APPLIED",
          appliedAt: now,
          approvedById,
          entityProfileId: profile.id,
        },
      });
    }

    return activated;
};

export const applyCompetencyProfile = async (prisma, params) =>
  prisma.$transaction(async (tx) => applyCompetencyProfileTx(tx, params));

export const submitCompetencySection = async (
  prisma,
  { companyId, profileId, actorUserId },
) => {
  const profile = await loadProfile(prisma, companyId, profileId);
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }
  assertManagerCompetencyProfile(profile);

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });

  assertCompetencyProfileWritable(profile);

  return prisma.$transaction(async (tx) => {
    await tx.entityProfile.update({
      where: { id: profileId },
      data: { status: "PENDING_APPROVAL" },
    });

    await tx.entityProfileSection.updateMany({
      where: {
        companyId,
        profileId,
        sectionType: "COMPETENCY",
        status: "DRAFT",
      },
      data: { status: "PENDING_APPROVAL" },
    });

    const config = getJunctionConfig(profile.scope);
    await tx[config.delegate].updateMany({
      where: {
        companyId,
        profileId,
        status: "DRAFT",
      },
      data: { status: "PENDING_APPROVAL" },
    });

    return loadProfile(tx, companyId, profileId);
  });
};

export const rejectCompetencyProfile = async (
  prisma,
  { companyId, profileId, actorUserId },
) => {
  const profile = await loadProfile(prisma, companyId, profileId);
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }
  assertManagerCompetencyProfile(profile);

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.APPROVE,
  });

  if (profile.status !== "PENDING_APPROVAL") {
    throw createError(
      "فقط نسخه در انتظار تأیید قابل رد است",
      409,
      "ENTITY_PROFILE_NOT_REJECTABLE",
    );
  }

  return prisma.$transaction(async (tx) => {
    await tx.entityProfile.update({
      where: { id: profileId },
      data: { status: "DRAFT" },
    });

    await tx.entityProfileSection.updateMany({
      where: {
        companyId,
        profileId,
        sectionType: "COMPETENCY",
        status: "PENDING_APPROVAL",
      },
      data: { status: "DRAFT" },
    });

    const config = getJunctionConfig(profile.scope);
    await tx[config.delegate].updateMany({
      where: {
        companyId,
        profileId,
        status: "PENDING_APPROVAL",
      },
      data: { status: "DRAFT" },
    });

    return loadProfile(tx, companyId, profileId);
  });
};

export const replaceCompetencyLinesForProfile = async (
  prisma,
  { companyId, profileId, lines, actorUserId, source = "MANAGER", aiRunId = null },
) => {
  const profile = await loadProfile(prisma, companyId, profileId);
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }
  assertManagerCompetencyProfile(profile);
  if (source !== "MANAGER" || profile.contentSource !== "MANAGER" || aiRunId) {
    throw createError(
      "مدیریت شایستگی‌های هوش مصنوعی از این مسیر مجاز نیست",
      403,
      "COMPETENCY_SOURCE_MUTATION_FORBIDDEN",
    );
  }

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.WRITE,
  });

  const config = getJunctionConfig(profile.scope);
  const competencyIds = lines.map((item) => item.competencyId);

  return prisma.$transaction(async (tx) => {
    const competencies = await tx.competency.findMany({
      where: { companyId, id: { in: competencyIds }, status: "ACTIVE" },
      select: { id: true },
    });
    const allowed = new Set(competencies.map((item) => item.id));
    for (const competencyId of competencyIds) {
      if (!allowed.has(competencyId)) {
        throw createError(
          "شایستگی انتخاب‌شده پیدا نشد، فعال نیست یا متعلق به این شرکت نیست",
          400,
          "INVALID_COMPETENCY_LINE",
        );
      }
    }

    const levelIds = lines.map(
      (item) => item[config.levelField] ?? item.requiredLevelId ?? item.expectedLevelId,
    );
    const levels = await tx.competencyLevel.findMany({
      where: {
        id: { in: levelIds },
        competencyId: { in: competencyIds },
      },
      select: { id: true, competencyId: true },
    });
    const competencyByLevelId = new Map(
      levels.map((level) => [level.id, level.competencyId]),
    );

    for (const item of lines) {
      const levelId =
        item[config.levelField] ?? item.requiredLevelId ?? item.expectedLevelId;
      if (competencyByLevelId.get(levelId) !== item.competencyId) {
        throw createError(
          "سطح موردنیاز متعلق به شایستگی انتخاب‌شده نیست",
          400,
          "INVALID_COMPETENCY_LEVEL",
        );
      }
    }

    return replaceDraftJunctionLines(tx, {
      companyId,
      profile,
      lines,
      source,
      aiRunId,
      extraLineFields: (item) => ({
        importance: item.importance,
        weight: item.weight,
        description: item.description,
        assessmentMethod: item.assessmentMethod ?? null,
      }),
    });
  });
};

export const listJunctionLinesByProfile = async (
  prisma,
  { companyId, profileId, actorUserId },
) => {
  const profile = await loadProfile(prisma, companyId, profileId);
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile,
    action: GOAL_DEFINITION_ACTIONS.READ,
  });

  const config = getJunctionConfig(profile.scope);
  return prisma[config.delegate].findMany({
    where: {
      companyId,
      profileId,
    },
    orderBy: [{ competencyId: "asc" }, { id: "asc" }],
  });
};

export const listEntityProfilesForOwner = async (
  prisma,
  { companyId, scope, owner, actorUserId, contentSource = "MANAGER" },
) => {
  const probe = {
    id: "probe",
    companyId,
    scope,
    contentSource,
    ...owner,
    status: "DRAFT",
    sections: [{ sectionType: "COMPETENCY" }],
  };

  await assertGoalDefinitionActor(prisma, {
    userId: actorUserId,
    companyId,
    profile: probe,
    action: GOAL_DEFINITION_ACTIONS.READ,
  });

  return prisma.entityProfile.findMany({
    where: {
      companyId,
      scope,
      contentSource,
      departmentId: owner.departmentId ?? null,
      positionId: owner.positionId ?? null,
      jobId: owner.jobId ?? null,
      employeeId: owner.employeeId ?? null,
    },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      status: true,
      contentSource: true,
      createdAt: true,
      activatedAt: true,
      approvedAt: true,
    },
  });
};

export const compareProfileCompetencyVersions = async (
  prisma,
  { companyId, leftProfileId, rightProfileId, actorUserId },
) => {
  const [left, right] = await Promise.all([
    loadProfile(prisma, companyId, leftProfileId),
    loadProfile(prisma, companyId, rightProfileId),
  ]);

  if (!left || !right) {
    throw createError("یکی از نسخه‌های پروفایل پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  for (const profile of [left, right]) {
    await assertGoalDefinitionActor(prisma, {
      userId: actorUserId,
      companyId,
      profile,
      action: GOAL_DEFINITION_ACTIONS.READ,
    });
  }

  const config = getJunctionConfig(left.scope);
  if (right.scope !== left.scope) {
    throw createError("مقایسه فقط بین نسخه‌های هم‌سطح مجاز است", 400, "PROFILE_SCOPE_MISMATCH");
  }
  if (right.contentSource !== left.contentSource) {
    throw createError(
      "مقایسه فقط بین نسخه‌های متعلق به یک منبع مجاز است",
      400,
      "PROFILE_SOURCE_MISMATCH",
    );
  }

  const [leftLines, rightLines] = await Promise.all([
    prisma[config.delegate].findMany({
      where: { companyId, profileId: leftProfileId },
    }),
    prisma[config.delegate].findMany({
      where: { companyId, profileId: rightProfileId },
    }),
  ]);

  const byCompetency = (rows) =>
    new Map(rows.map((row) => [row.competencyId, row]));

  const leftMap = byCompetency(leftLines);
  const rightMap = byCompetency(rightLines);
  const competencyIds = new Set([...leftMap.keys(), ...rightMap.keys()]);

  const levelField = config.levelField;
  const diff = [];
  for (const competencyId of competencyIds) {
    const l = leftMap.get(competencyId) ?? null;
    const r = rightMap.get(competencyId) ?? null;
    if (!l || !r) {
      diff.push({
        competencyId,
        left: l,
        right: r,
        change: l && !r ? "removed" : "added",
      });
      continue;
    }
    if (l[levelField] !== r[levelField] || l.status !== r.status) {
      diff.push({ competencyId, left: l, right: r, change: "modified" });
    }
  }

  return {
    left: { id: left.id, version: left.version, status: left.status },
    right: { id: right.id, version: right.version, status: right.status },
    diff,
  };
};

export const replaceAndApplyOwnerCompetenciesTx = async (
  tx,
  {
    companyId,
    scope,
    owner,
    createdById,
    lines,
    extraLineFields,
    select,
    mapRow,
  },
) => {
  const profile = await findOrCreateDraftCompetencyProfile(tx, {
    companyId,
    scope,
    owner,
    createdById,
  });

  await replaceDraftJunctionLines(tx, {
    companyId,
    profile,
    lines,
    extraLineFields,
  });

  await applyCompetencyProfileTx(tx, {
    companyId,
    profileId: profile.id,
    approvedById: createdById,
    actorUserId: createdById,
    skipAuth: true,
  });

  const config = getJunctionConfig(scope);
  const ownerWhere =
    scope === "JOB"
      ? { companyId, jobId: owner.jobId }
      : scope === "POSITION"
        ? { companyId, positionId: owner.positionId }
        : ownerWhereFromProfile({ companyId, scope, ...owner });

  const rows = await tx[config.delegate].findMany({
    where: effectiveCompetencyLineWhere(ownerWhere),
    orderBy: [{ competency: { name: "asc" } }, { id: "asc" }],
    ...(select ? { select } : {}),
  });

  return mapRow ? rows.map(mapRow) : rows;
};

export const replaceAndApplyOwnerCompetencies = async (prisma, params) =>
  prisma.$transaction(async (tx) => replaceAndApplyOwnerCompetenciesTx(tx, params));

export const ownerForScope = (scope, ids) => {
  switch (scope) {
    case "JOB":
      return { jobId: ids.jobId };
    case "POSITION":
      return { positionId: ids.positionId };
    default:
      return ownerFromProfile({ scope, ...ids });
  }
};