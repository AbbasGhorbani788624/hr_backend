import { createError } from "../../errors/error.js";

export const countDraftSnapshotPositionActiveDependencies = async (
  tx,
  { companyId, versionId, positionEntityId },
) => {
  const [assignments, parentRels, childRels, managedDepts] = await Promise.all([
    tx.orgStructureVersionEmployeePositionAssignment.count({
      where: {
        versionId,
        companyId,
        positionEntityId,
        status: "ACTIVE",
      },
    }),
    tx.orgStructureVersionPositionRelation.count({
      where: {
        versionId,
        companyId,
        childPositionEntityId: positionEntityId,
        status: "ACTIVE",
      },
    }),
    tx.orgStructureVersionPositionRelation.count({
      where: {
        versionId,
        companyId,
        parentPositionEntityId: positionEntityId,
        status: "ACTIVE",
      },
    }),
    tx.orgStructureVersionDepartment.count({
      where: {
        versionId,
        companyId,
        managerPositionEntityId: positionEntityId,
        status: "ACTIVE",
      },
    }),
  ]);

  return assignments + parentRels + childRels + managedDepts;
};

export const assertDraftPositionDeactivatable = async (
  tx,
  { companyId, versionId, entityId },
) => {
  const dependencyCount = await countDraftSnapshotPositionActiveDependencies(tx, {
    companyId,
    versionId,
    positionEntityId: entityId,
  });
  if (dependencyCount > 0) {
    throw createError(
      "غیرفعال‌سازی پست دارای انتساب فعال کارمند یا وابستگی سازمانی فعال ممکن نیست",
      409,
      "POSITION_HAS_ACTIVE_DEPENDENCIES",
    );
  }
};

export const assertDraftJobDeactivatable = async (
  tx,
  { companyId, versionId, entityId },
) => {
  const [childJobs, assignments] = await Promise.all([
    tx.orgStructureVersionJob.count({
      where: {
        versionId,
        companyId,
        parentJobEntityId: entityId,
        status: "ACTIVE",
      },
    }),
    tx.orgStructureVersionEmployeeJobAssignment.count({
      where: {
        versionId,
        companyId,
        jobEntityId: entityId,
        status: "ACTIVE",
      },
    }),
  ]);

  if (childJobs > 0 || assignments > 0) {
    throw createError(
      "غیرفعال‌سازی شغل دارای انتساب یا وابستگی فعال ممکن نیست",
      409,
      "JOB_HAS_ACTIVE_DEPENDENCIES",
    );
  }
};

/**
 * قبل از INACTIVE کردن واحد در Snapshot: زیرواحد فعال، پست‌های مسدودکننده، آبشار پست‌های خالی.
 */
export const applyDraftDepartmentDeactivation = async (
  tx,
  { companyId, versionId, entityId },
) => {
  const activeChildCount = await tx.orgStructureVersionDepartment.count({
    where: { versionId, companyId, parentEntityId: entityId, status: "ACTIVE" },
  });
  if (activeChildCount > 0) {
    throw createError(
      "واحد دارای زیرمجموعهٔ فعال است و حذف آن مجاز نیست",
      409,
      "DEPARTMENT_HAS_CHILDREN",
    );
  }

  const activePositions = await tx.orgStructureVersionPosition.findMany({
    where: { versionId, companyId, departmentEntityId: entityId, status: "ACTIVE" },
    select: { id: true, entityId: true, title: true },
  });

  const blockingTitles = [];
  const deactivatePositionIds = [];

  for (const position of activePositions) {
    const dependencyCount = await countDraftSnapshotPositionActiveDependencies(tx, {
      companyId,
      versionId,
      positionEntityId: position.entityId,
    });
    if (dependencyCount > 0) {
      blockingTitles.push(position.title);
    } else {
      deactivatePositionIds.push(position.id);
    }
  }

  if (blockingTitles.length > 0) {
    const quoted = blockingTitles.map((title) => `«${title}»`).join("، ");
    throw createError(
      `واحد دارای پست‌های فعال با انتساب کارمند یا وابستگی سازمانی است: ${quoted}. ابتدا از گام پست‌ها آن‌ها را جدا یا غیرفعال کنید.`,
      409,
      "DEPARTMENT_HAS_POSITIONS",
      { positionTitles: blockingTitles },
    );
  }

  if (deactivatePositionIds.length > 0) {
    await tx.orgStructureVersionPosition.updateMany({
      where: { id: { in: deactivatePositionIds }, companyId, versionId },
      data: { status: "INACTIVE" },
    });
  }

  return { deactivatedPositionCount: deactivatePositionIds.length };
};

export const assertDraftJobParentChainActive = async (
  tx,
  { companyId, versionId, jobEntityId, parentJobEntityId },
) => {
  if (parentJobEntityId == null) {
    return;
  }

  if (jobEntityId && parentJobEntityId === jobEntityId) {
    throw createError(
      "یک شغل نمی‌تواند والد خودش باشد",
      400,
      "JOB_HIERARCHY_CYCLE",
    );
  }

  const jobs = await tx.orgStructureVersionJob.findMany({
    where: { versionId, companyId },
    select: { entityId: true, parentJobEntityId: true, status: true },
  });
  const jobsById = new Map(jobs.map((row) => [row.entityId, row]));
  const visited = new Set(jobEntityId ? [jobEntityId] : []);

  let ancestorId = parentJobEntityId;
  while (ancestorId) {
    if (visited.has(ancestorId)) {
      throw createError(
        "تغییر والد باعث ایجاد چرخه در ساختار مشاغل می‌شود",
        400,
        "JOB_HIERARCHY_CYCLE",
      );
    }
    visited.add(ancestorId);
    const ancestor = jobsById.get(ancestorId);
    if (!ancestor) {
      throw createError(
        "شغل والد پیدا نشد یا در Snapshot این نسخه وجود ندارد",
        400,
        "INVALID_PARENT_JOB",
      );
    }
    if (ancestor.status !== "ACTIVE") {
      throw createError(
        "انتخاب شغل غیرفعال در زنجیره والدها مجاز نیست",
        400,
        "INACTIVE_PARENT_JOB",
      );
    }
    ancestorId = ancestor.parentJobEntityId ?? null;
  }
};