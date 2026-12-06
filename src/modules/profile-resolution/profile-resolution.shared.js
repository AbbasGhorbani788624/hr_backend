import { selectEntityProfileForAsOfDate } from "./entity-profile-effective.js";

export const ownerIdForScope = (scope, ids) => {
  switch (scope) {
    case "COMPANY":
      return ids.companyId;
    case "DEPARTMENT":
      return ids.departmentId;
    case "POSITION":
      return ids.positionId;
    case "JOB":
      return ids.jobId;
    case "EMPLOYEE":
      return ids.employeeId;
    default:
      return null;
  }
};

export const buildOwnerDescriptors = (context) => {
  const descriptors = [];
  if (context.companyId) {
    descriptors.push({
      scope: "COMPANY",
      ownerId: context.companyId,
      where: {
        companyId: context.companyId,
        scope: "COMPANY",
        contentSource: "MANAGER",
        status: { in: ["ACTIVE", "SUPERSEDED"] },
      },
    });
  }
  const workDepartmentId =
    context.workDepartmentId ?? context.departmentId ?? null;
  if (workDepartmentId) {
    descriptors.push({
      scope: "DEPARTMENT",
      ownerId: workDepartmentId,
      where: {
        companyId: context.companyId,
        scope: "DEPARTMENT",
        departmentId: workDepartmentId,
        contentSource: "MANAGER",
        status: { in: ["ACTIVE", "SUPERSEDED"] },
      },
    });
  }
  if (context.positionId) {
    descriptors.push({
      scope: "POSITION",
      ownerId: context.positionId,
      where: {
        companyId: context.companyId,
        scope: "POSITION",
        positionId: context.positionId,
        contentSource: "MANAGER",
        status: { in: ["ACTIVE", "SUPERSEDED"] },
      },
    });
  }
  if (context.jobId) {
    descriptors.push({
      scope: "JOB",
      ownerId: context.jobId,
      where: {
        companyId: context.companyId,
        scope: "JOB",
        jobId: context.jobId,
        contentSource: "MANAGER",
        status: { in: ["ACTIVE", "SUPERSEDED"] },
      },
    });
  }
  if (context.employeeId) {
    descriptors.push({
      scope: "EMPLOYEE",
      ownerId: context.employeeId,
      where: {
        companyId: context.companyId,
        scope: "EMPLOYEE",
        employeeId: context.employeeId,
        contentSource: "MANAGER",
        status: { in: ["ACTIVE", "SUPERSEDED"] },
      },
    });
  }
  return descriptors;
};

export const loadProfilesEffectiveOnDate = async (
  prisma,
  descriptors,
  asOfDate,
  contentSource = "MANAGER",
) => {
  if (descriptors.length === 0) {
    return new Map();
  }

  const profiles = await prisma.entityProfile.findMany({
    where: {
      OR: descriptors.map((item) => ({
        ...item.where,
        contentSource,
      })),
    },
    select: {
      id: true,
      version: true,
      scope: true,
      contentSource: true,
      status: true,
      companyId: true,
      departmentId: true,
      positionId: true,
      jobId: true,
      employeeId: true,
      effectiveFrom: true,
      effectiveTo: true,
      activatedAt: true,
    },
  });

  const grouped = new Map();
  for (const profile of profiles) {
    const ownerId = ownerIdForScope(profile.scope, profile);
    const key = `${profile.scope}:${ownerId}`;
    const bucket = grouped.get(key) ?? [];
    bucket.push(profile);
    grouped.set(key, bucket);
  }

  const byScopeOwner = new Map();
  for (const [key, bucket] of grouped) {
    const chosen = selectEntityProfileForAsOfDate(bucket, asOfDate);
    if (chosen) {
      byScopeOwner.set(key, chosen);
    }
  }
  return byScopeOwner;
};