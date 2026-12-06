import { createError } from "../../errors/error.js";
import {
  assertAiRunEntityProfileLink,
  assertAiRunIdempotentPayload,
  assertEntityProfileOwnerShape,
} from "./entity-profile.validation.js";

const defaultSectionSources = {
  PERFORMANCE: "MANAGER",
  COMPETENCY: "MANAGER",
};

const findIdempotentAiRun = (tx, companyId, idempotencyKey) =>
  tx.aiRun.findFirst({
    where: { companyId, idempotencyKey },
  });

const isIdempotencyUniqueViolation = (error, idempotencyKey) =>
  error?.code === "P2002" && Boolean(idempotencyKey);

export const createDraftEntityProfileTx = async (
  tx,
  {
    companyId,
    scope,
    owner,
    contentSource = "MANAGER",
    createdById,
    version = null,
    effectiveFrom = null,
    effectiveTo = null,
  },
) => {
  assertEntityProfileOwnerShape(scope, owner);

  const ownerVersionWhere = {
    companyId,
    scope,
    departmentId: owner.departmentId ?? null,
    positionId: owner.positionId ?? null,
    jobId: owner.jobId ?? null,
    employeeId: owner.employeeId ?? null,
    contentSource,
  };
  const resolvedVersion =
    version ??
    ((
      await tx.entityProfile.aggregate({
        where: ownerVersionWhere,
        _max: { version: true },
      })
    )._max.version ?? 0) + 1;

  if (resolvedVersion < 1) {
    throw createError("نسخه پروفایل باید حداقل ۱ باشد", 400, "INVALID_PROFILE_VERSION");
  }

  const profile = await tx.entityProfile.create({
    data: {
      companyId,
      scope,
      contentSource,
      departmentId: owner.departmentId ?? null,
      positionId: owner.positionId ?? null,
      jobId: owner.jobId ?? null,
      employeeId: owner.employeeId ?? null,
      version: resolvedVersion,
      status: "DRAFT",
      effectiveFrom,
      effectiveTo,
      createdById,
    },
  });

  await tx.entityProfileSection.createMany({
    data: [
      {
        companyId,
        profileId: profile.id,
        sectionType: "PERFORMANCE",
        source: defaultSectionSources.PERFORMANCE,
        status: "DRAFT",
      },
      {
        companyId,
        profileId: profile.id,
        sectionType: "COMPETENCY",
        source: contentSource === "AI" ? "AI" : defaultSectionSources.COMPETENCY,
        status: "DRAFT",
      },
    ],
  });

  return tx.entityProfile.findUnique({
    where: { id: profile.id },
    include: { sections: true },
  });
};

export const createDraftEntityProfile = async (prisma, params) =>
  prisma.$transaction(async (tx) => createDraftEntityProfileTx(tx, params));

export const createAiRun = async (
  prisma,
  {
    companyId,
    scope,
    owner,
    targetSection,
    inputSnapshot,
    inputHash,
    requestedById,
    entityProfileId = null,
    idempotencyKey = null,
    model = null,
    promptVersion = null,
  },
) => {
  assertEntityProfileOwnerShape(scope, owner);

  const createPayload = {
    companyId,
    scope,
    departmentId: owner.departmentId ?? null,
    positionId: owner.positionId ?? null,
    jobId: owner.jobId ?? null,
    employeeId: owner.employeeId ?? null,
    entityProfileId,
    targetSection,
    status: "PENDING",
    inputSnapshot,
    inputHash,
    requestedById,
    idempotencyKey,
    model,
    promptVersion,
  };

  return prisma.$transaction(async (tx) => {
    if (entityProfileId) {
      const profile = await tx.entityProfile.findFirst({
        where: { id: entityProfileId, companyId },
      });
      assertAiRunEntityProfileLink(companyId, scope, owner, profile);
    }

    if (idempotencyKey) {
      const existing = await findIdempotentAiRun(tx, companyId, idempotencyKey);
      if (existing) {
        assertAiRunIdempotentPayload(existing, inputHash);
        return existing;
      }
    }

    try {
      return await tx.aiRun.create({ data: createPayload });
    } catch (error) {
      if (!isIdempotencyUniqueViolation(error, idempotencyKey)) {
        throw error;
      }

      const existing = await findIdempotentAiRun(tx, companyId, idempotencyKey);
      if (!existing) {
        throw error;
      }

      assertAiRunIdempotentPayload(existing, inputHash);
      return existing;
    }
  });
};