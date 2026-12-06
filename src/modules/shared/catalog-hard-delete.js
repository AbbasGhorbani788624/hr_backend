import { createError } from "../../errors/error.js";

const POSITION_DEPENDENCY_LABELS = {
  employeeAssignments: "انتساب کارمند",
  parentRelations: "ارتباط والد پست",
  childRelations: "ارتباط فرزند پست",
  managedDepartments: "پست مدیریتی واحد",
  jobRequirements: "ارتباط پست–شغل",
  responsibilities: "مسئولیت‌های پست",
  authorities: "اختیارات پست",
  conditions: "شرایط پست",
  competencies: "شایستگی مرتبط با پست",
  userPositionScopes: "محدوده دسترسی کاربر",
  positionPermissions: "مجوز پست",
};

const JOB_DEPENDENCY_LABELS = {
  employeeAssignments: "انتساب شغل کارمند",
  positionRequirements: "ارتباط پست–شغل",
  childJobs: "شغل فرزند",
  careerPathsFrom: "مسیر شغلی (مبدأ)",
  careerPathsTo: "مسیر شغلی (مقصد)",
  analyses: "تحلیل شغل",
  competencies: "شایستگی مرتبط با شغل",
};

const POSITION_HISTORICAL_KEYS = new Set([
  "employeeAssignments",
  "managedDepartments",
  "userPositionScopes",
  "positionPermissions",
]);

const JOB_HISTORICAL_KEYS = new Set(["employeeAssignments"]);

const listBlockers = (counts, labels) =>
  Object.entries(counts ?? {})
    .filter(([, count]) => count > 0)
    .map(([key, count]) => ({
      key,
      count,
      label: labels[key] ?? key,
    }));

const throwIfBlockers = (blockers, entityLabel, code) => {
  if (blockers.length === 0) {
    return;
  }
  const summary = blockers.map((item) => `${item.label} (${item.count})`).join("، ");
  throw createError(
    `حذف دائمی ${entityLabel} به‌خاطر وابستگی ممکن نیست: ${summary}. برای خروج از ساختار فعال از «غیرفعال» استفاده کنید.`,
    409,
    code,
    { blockers },
  );
};

const positionWithDependenciesSelect = {
  id: true,
  companyId: true,
  title: true,
  positionCode: true,
  _count: {
    select: {
      employeeAssignments: true,
      parentRelations: true,
      childRelations: true,
      managedDepartments: true,
      jobRequirements: true,
      responsibilities: true,
      authorities: true,
      conditions: true,
      competencies: true,
      userPositionScopes: true,
      positionPermissions: true,
    },
  },
};

const jobWithDependenciesSelect = {
  id: true,
  companyId: true,
  title: true,
  code: true,
  _count: {
    select: {
      employeeAssignments: true,
      positionRequirements: true,
      childJobs: true,
      careerPathsFrom: true,
      careerPathsTo: true,
      analyses: true,
      competencies: true,
    },
  },
};

const purgePositionSetup = async (tx, companyId, positionId) => {
  await tx.positionJobRequirement.deleteMany({
    where: { positionId, companyId },
  });
  await tx.positionRelation.deleteMany({
    where: {
      companyId,
      OR: [{ parentPositionId: positionId }, { childPositionId: positionId }],
    },
  });
  await tx.positionCompetency.deleteMany({
    where: { positionId, companyId },
  });
};

const purgeJobSetup = async (tx, companyId, jobId) => {
  await tx.positionJobRequirement.deleteMany({
    where: { jobId, companyId },
  });
  await tx.jobCompetency.deleteMany({
    where: { jobId, companyId },
  });
  await tx.jobCareerPath.deleteMany({
    where: {
      companyId,
      OR: [{ fromJobId: jobId }, { toJobId: jobId }],
    },
  });
  await tx.jobAnalysis.deleteMany({
    where: { jobId, companyId },
  });
};

const hasHistorical = (counts, keys) =>
  [...keys].some((key) => (counts?.[key] ?? 0) > 0);

const hasClearable = (counts, historicalKeys) =>
  Object.entries(counts ?? {}).some(
    ([key, count]) => count > 0 && !historicalKeys.has(key),
  );

export const hardDeletePositionInTx = async (tx, companyId, positionId) => {
  const position = await tx.position.findFirst({
    where: { id: positionId, companyId },
    select: positionWithDependenciesSelect,
  });
  if (!position) {
    throw createError("پست سازمانی پیدا نشد", 404, "POSITION_NOT_FOUND");
  }

  if (hasHistorical(position._count, POSITION_HISTORICAL_KEYS)) {
    throwIfBlockers(
      listBlockers(position._count, POSITION_DEPENDENCY_LABELS),
      "پست",
      "POSITION_HAS_DEPENDENCIES",
    );
  }

  if (hasClearable(position._count, POSITION_HISTORICAL_KEYS)) {
    await purgePositionSetup(tx, companyId, positionId);
    const refreshed = await tx.position.findFirst({
      where: { id: positionId, companyId },
      select: positionWithDependenciesSelect,
    });
    throwIfBlockers(
      listBlockers(refreshed?._count, POSITION_DEPENDENCY_LABELS),
      "پست",
      "POSITION_HAS_DEPENDENCIES",
    );
  }

  return tx.position.delete({
    where: { id: positionId, companyId },
    select: { id: true, title: true, positionCode: true },
  });
};

export const hardDeleteJobInTx = async (tx, companyId, jobId) => {
  const job = await tx.job.findFirst({
    where: { id: jobId, companyId },
    select: jobWithDependenciesSelect,
  });
  if (!job) {
    throw createError("شغل پیدا نشد", 404, "JOB_NOT_FOUND");
  }

  const childJobs = await tx.job.findMany({
    where: { parentJobId: jobId, companyId },
    select: { id: true },
  });
  for (const child of childJobs) {
    await hardDeleteJobInTx(tx, companyId, child.id);
  }

  if (hasHistorical(job._count, JOB_HISTORICAL_KEYS)) {
    throwIfBlockers(
      listBlockers(job._count, JOB_DEPENDENCY_LABELS),
      "شغل",
      "JOB_HAS_DEPENDENCIES",
    );
  }

  if (hasClearable(job._count, JOB_HISTORICAL_KEYS)) {
    await purgeJobSetup(tx, companyId, jobId);
    const refreshed = await tx.job.findFirst({
      where: { id: jobId, companyId },
      select: jobWithDependenciesSelect,
    });
    throwIfBlockers(
      listBlockers(refreshed?._count, JOB_DEPENDENCY_LABELS),
      "شغل",
      "JOB_HAS_DEPENDENCIES",
    );
  }

  return tx.job.delete({
    where: { id: jobId, companyId },
    select: { id: true, title: true, code: true },
  });
};

export const hardDeleteDepartmentInTx = async (tx, companyId, departmentId) => {
  const department = await tx.department.findFirst({
    where: { id: departmentId, companyId },
    select: { id: true, name: true },
  });
  if (!department) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  const children = await tx.department.findMany({
    where: { parentId: departmentId, companyId },
    select: { id: true },
  });
  for (const child of children) {
    await hardDeleteDepartmentInTx(tx, companyId, child.id);
  }

  const positions = await tx.position.findMany({
    where: { departmentId: departmentId, companyId },
    select: { id: true },
  });
  const positionIds = positions.map((row) => row.id);
  if (positionIds.length > 0) {
    await tx.department.updateMany({
      where: { companyId, managerPositionId: { in: positionIds } },
      data: { managerPositionId: null },
    });
  }
  for (const position of positions) {
    await hardDeletePositionInTx(tx, companyId, position.id);
  }

  await tx.departmentCompetencyPropagation.deleteMany({
    where: { departmentId, companyId },
  });
  await tx.departmentCompetency.deleteMany({
    where: { departmentId, companyId },
  });

  await tx.department.delete({
    where: { id: departmentId },
  });

  return { id: departmentId, name: department.name };
};