import { createError } from "../../errors/error.js";
import { detectEntityHierarchyCycle } from "./org-structure-version-hierarchy-cycle.util.js";

const jobHierarchyRows = (jobs) =>
  jobs.map((row) => ({
    entityId: row.entityId,
    parentEntityId: row.parentJobEntityId ?? null,
    name: row.title ?? row.name ?? row.entityId,
  }));

const familyHierarchyRows = (families) =>
  families.map((row) => ({
    entityId: row.entityId,
    parentEntityId: row.parentEntityId ?? null,
    name: row.name ?? row.entityId,
  }));

/**
 * بررسی‌های ساختاری Snapshot مشاغل (بدون وابستگی Live) — برای preflight انتشار/فعال‌سازی.
 */
export const collectSnapshotJobStructuralCriticalIssues = (content) => {
  const critical = [];
  const families = content.jobFamilies ?? [];
  const levels = content.jobLevels ?? [];
  const jobs = content.jobs ?? [];
  const familyById = new Map(families.map((row) => [row.entityId, row]));
  const levelById = new Map(levels.map((row) => [row.entityId, row]));
  const jobById = new Map(jobs.map((row) => [row.entityId, row]));

  if (detectEntityHierarchyCycle(familyHierarchyRows(families))) {
    critical.push({
      kind: "JOB_FAMILY_HIERARCHY_CYCLE",
      severity: "critical",
      message: "سلسله‌مراتب خانواده‌های شغلی در Snapshot دارای چرخه است.",
    });
  }

  if (detectEntityHierarchyCycle(jobHierarchyRows(jobs))) {
    critical.push({
      kind: "JOB_HIERARCHY_CYCLE",
      severity: "critical",
      message: "سلسله‌مراتب شغل‌ها در Snapshot دارای چرخه است.",
    });
  }

  for (const family of families) {
    if (family.parentEntityId && !familyById.has(family.parentEntityId)) {
      critical.push({
        kind: "SNAPSHOT_BROKEN_JOB_FAMILY_PARENT",
        severity: "critical",
        jobFamilyName: family.name,
        message: `خانواده شغلی «${family.name}» به والد ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
  }

  for (const job of jobs) {
    if (job.parentJobEntityId && !jobById.has(job.parentJobEntityId)) {
      critical.push({
        kind: "SNAPSHOT_BROKEN_JOB_PARENT",
        severity: "critical",
        jobTitle: job.title,
        message: `شغل «${job.title}» به والد ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
    if (job.jobFamilyEntityId && !familyById.has(job.jobFamilyEntityId)) {
      critical.push({
        kind: "SNAPSHOT_BROKEN_JOB_FAMILY_REF",
        severity: "critical",
        jobTitle: job.title,
        message: `شغل «${job.title}» به خانواده شغلی ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
    if (job.jobLevelEntityId && !levelById.has(job.jobLevelEntityId)) {
      critical.push({
        kind: "SNAPSHOT_BROKEN_JOB_LEVEL_REF",
        severity: "critical",
        jobTitle: job.title,
        message: `شغل «${job.title}» به رده شغلی ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
  }

  return critical;
};

export const assertDraftJobParentInVersion = async (
  tx,
  { companyId, versionId, jobEntityId, parentJobEntityId },
) => {
  if (parentJobEntityId == null) {
    return;
  }
  if (parentJobEntityId === jobEntityId) {
    throw createError(
      "شغل نمی‌تواند والد سلسله‌مراتبی خودش باشد",
      400,
      "DRAFT_JOB_PARENT_SELF",
    );
  }
  const parent = await tx.orgStructureVersionJob.findFirst({
    where: { versionId, companyId, entityId: parentJobEntityId },
    select: { entityId: true },
  });
  if (!parent) {
    throw createError(
      "شغل والد در Snapshot این نسخه پیدا نشد",
      400,
      "DRAFT_JOB_PARENT_NOT_IN_VERSION",
    );
  }
};

export const assertNoDraftJobHierarchyCycle = async (
  tx,
  { companyId, versionId, mutate },
) => {
  const jobs = await tx.orgStructureVersionJob.findMany({
    where: { versionId, companyId },
    select: { entityId: true, parentJobEntityId: true, title: true },
  });
  const projected = mutate(jobs);
  if (detectEntityHierarchyCycle(jobHierarchyRows(projected))) {
    throw createError(
      "سلسله‌مراتب شغل‌ها در نسخه دارای چرخه می‌شود",
      409,
      "DRAFT_JOB_HIERARCHY_CYCLE",
    );
  }
};

export const assertDraftJobFamilyParentInVersion = async (
  tx,
  { companyId, versionId, familyEntityId, parentEntityId },
) => {
  if (parentEntityId == null) {
    return;
  }
  if (parentEntityId === familyEntityId) {
    throw createError(
      "خانواده شغلی نمی‌تواند والد خودش باشد",
      400,
      "DRAFT_JOB_FAMILY_PARENT_SELF",
    );
  }
  const parent = await tx.orgStructureVersionJobFamily.findFirst({
    where: { versionId, companyId, entityId: parentEntityId },
    select: { entityId: true },
  });
  if (!parent) {
    throw createError(
      "خانواده شغلی والد در Snapshot این نسخه پیدا نشد",
      400,
      "DRAFT_JOB_FAMILY_PARENT_NOT_IN_VERSION",
    );
  }
};

export const assertNoDraftJobFamilyHierarchyCycle = async (
  tx,
  { companyId, versionId, mutate },
) => {
  const families = await tx.orgStructureVersionJobFamily.findMany({
    where: { versionId, companyId },
    select: { entityId: true, parentEntityId: true, name: true },
  });
  const projected = mutate(families);
  if (detectEntityHierarchyCycle(familyHierarchyRows(projected))) {
    throw createError(
      "سلسله‌مراتب خانواده‌های شغلی در نسخه دارای چرخه می‌شود",
      409,
      "DRAFT_JOB_FAMILY_HIERARCHY_CYCLE",
    );
  }
};

export const assertDraftJobFamilyDeletable = async (
  tx,
  { companyId, versionId, entityId },
) => {
  const [childFamilies, jobsUsing] = await Promise.all([
    tx.orgStructureVersionJobFamily.count({
      where: { versionId, companyId, parentEntityId: entityId },
    }),
    tx.orgStructureVersionJob.count({
      where: { versionId, companyId, jobFamilyEntityId: entityId },
    }),
  ]);
  if (childFamilies > 0) {
    throw createError(
      "حذف خانواده شغلی دارای زیرمجموعه در این نسخه ممکن نیست",
      409,
      "DRAFT_JOB_FAMILY_HAS_CHILDREN",
    );
  }
  if (jobsUsing > 0) {
    throw createError(
      "حذف خانواده شغلی که شغل‌های این نسخه به آن اشاره می‌کنند ممکن نیست",
      409,
      "DRAFT_JOB_FAMILY_REFERENCED_BY_JOBS",
    );
  }
};

export const assertDraftJobLevelDeletable = async (
  tx,
  { companyId, versionId, entityId },
) => {
  const jobsUsing = await tx.orgStructureVersionJob.count({
    where: { versionId, companyId, jobLevelEntityId: entityId },
  });
  if (jobsUsing > 0) {
    throw createError(
      "حذف رده شغلی که شغل‌های این نسخه به آن اشاره می‌کنند ممکن نیست",
      409,
      "DRAFT_JOB_LEVEL_REFERENCED_BY_JOBS",
    );
  }
};

export const assertDraftJobDeletable = async (
  tx,
  { companyId, versionId, entityId },
) => {
  const [childJobs, links] = await Promise.all([
    tx.orgStructureVersionJob.count({
      where: { versionId, companyId, parentJobEntityId: entityId },
    }),
    tx.orgStructureVersionPositionJobLink.count({
      where: { versionId, companyId, jobEntityId: entityId },
    }),
  ]);
  if (childJobs > 0) {
    throw createError(
      "حذف شغلی که شغل فرزند در این نسخه دارد ممکن نیست",
      409,
      "DRAFT_JOB_HAS_CHILD_JOBS",
    );
  }
  if (links > 0) {
    throw createError(
      "حذف شغلی که پیوند پست–شغل در این نسخه دارد ممکن نیست",
      409,
      "DRAFT_JOB_REFERENCED_BY_POSITION_LINKS",
    );
  }
};