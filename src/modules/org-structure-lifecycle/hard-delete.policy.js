import { createError } from "../../errors/error.js";
import {
  assessEntityStructuralHistory,
} from "./structural-history.util.js";
import {
  listBlockers,
  throwLifecycleBlockers,
  throwStructuralHistoryBlocksHardDelete,
} from "./lifecycle-errors.util.js";

const POSITION_DEPENDENCY_LABELS = {
  employeeAssignments: "انتساب کارمند به پست",
  managedDepartments: "واحد با این پست مدیریتی",
  userPositionScopes: "محدوده دسترسی کاربر",
  positionPermissions: "مجوز پست",
  entityProfiles: "نسخهٔ پروفایل سازمانی",
  aiRuns: "اجرای هوش مصنوعی مرتبط",
  parentRelations: "رابطهٔ مدیریتی (فرزند)",
  childRelations: "رابطهٔ مدیریتی (والد)",
  responsibilities: "مسئولیت پست",
  authorities: "اختیار پست",
  conditions: "شرایط پست",
  competencies: "شایستگی پست",
  competencyPropagationTargets: "هدف انتشار شایستگی",
};

const JOB_DEPENDENCY_LABELS = {
  employeeAssignments: "انتساب شغل کارمند",
  childJobs: "شغل زیرمجموعه",
  careerPathsFrom: "مسیر شغلی (مبدأ)",
  careerPathsTo: "مسیر شغلی (مقصد)",
  analyses: "تحلیل شغل",
  competencies: "شایستگی شغل",
  entityProfiles: "نسخهٔ پروفایل سازمانی",
  aiRuns: "اجرای هوش مصنوعی مرتبط",
};

const POSITION_HISTORICAL_KEYS = new Set([
  "employeeAssignments",
  "managedDepartments",
  "userPositionScopes",
  "positionPermissions",
  "entityProfiles",
  "aiRuns",
]);

const JOB_HISTORICAL_KEYS = new Set(["employeeAssignments", "entityProfiles", "aiRuns", "analyses"]);

const positionHardDeleteSelect = {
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
      responsibilities: true,
      authorities: true,
      conditions: true,
      competencies: true,
      userPositionScopes: true,
      positionPermissions: true,
      entityProfiles: true,
      aiRuns: true,
      competencyPropagationTargets: true,
    },
  },
};

const jobHardDeleteSelect = {
  id: true,
  companyId: true,
  title: true,
  code: true,
  _count: {
    select: {
      employeeAssignments: true,
      childJobs: true,
      careerPathsFrom: true,
      careerPathsTo: true,
      analyses: true,
      competencies: true,
      entityProfiles: true,
      aiRuns: true,
    },
  },
};

const hasHistorical = (counts, keys) =>
  [...keys].some((key) => (counts?.[key] ?? 0) > 0);

const hasClearableSetup = (counts, historicalKeys) =>
  Object.entries(counts ?? {}).some(
    ([key, count]) => count > 0 && !historicalKeys.has(key),
  );

const purgePositionSetupOnly = async (tx, companyId, positionId) => {
  await tx.positionRelation.deleteMany({
    where: {
      companyId,
      OR: [{ parentPositionId: positionId }, { childPositionId: positionId }],
    },
  });
  await tx.positionCompetency.deleteMany({
    where: { positionId, companyId },
  });
  await tx.departmentCompetencyPropagationPosition.deleteMany({
    where: { positionId, companyId },
  });
};

const purgePositionStructuralIntervals = async (tx, companyId, positionId) => {
  await tx.positionResponsibilityInterval.deleteMany({
    where: { companyId, positionId },
  });
  await tx.positionAuthorityInterval.deleteMany({
    where: { companyId, positionId },
  });
  await tx.positionConditionInterval.deleteMany({
    where: { companyId, positionId },
  });
  await tx.positionStructureInterval.deleteMany({
    where: { companyId, positionId },
  });
};

const purgeJobSetupOnly = async (tx, companyId, jobId) => {
  await tx.jobCompetency.deleteMany({
    where: { jobId, companyId },
  });
  await tx.jobCareerPath.deleteMany({
    where: {
      companyId,
      OR: [{ fromJobId: jobId }, { toJobId: jobId }],
    },
  });
};

const purgeJobStructuralIntervals = async (tx, companyId, jobId) => {
  await tx.jobStructureInterval.deleteMany({
    where: { companyId, jobId },
  });
};

const purgeDepartmentStructuralIntervals = async (tx, companyId, departmentId) => {
  await tx.departmentStructureInterval.deleteMany({
    where: { companyId, departmentId },
  });
};

export const hardDeletePositionInTx = async (tx, companyId, positionId) => {
  const history = await assessEntityStructuralHistory(
    tx,
    "position",
    companyId,
    positionId,
  );
  if (history.hasStructuralHistory) {
    throwStructuralHistoryBlocksHardDelete("پست سازمانی", "POSITION_STRUCTURAL_HISTORY");
  }

  const position = await tx.position.findFirst({
    where: { id: positionId, companyId },
    select: positionHardDeleteSelect,
  });
  if (!position) {
    throw createError("پست سازمانی پیدا نشد", 404, "POSITION_NOT_FOUND");
  }

  if (hasHistorical(position._count, POSITION_HISTORICAL_KEYS)) {
    throwLifecycleBlockers(
      listBlockers(
        Object.entries(position._count)
          .filter(([key]) => POSITION_HISTORICAL_KEYS.has(key))
          .map(([key, count]) => ({
            key,
            count,
            label: POSITION_DEPENDENCY_LABELS[key] ?? key,
          })),
      ),
      { entityLabel: "حذف دائمی پست", code: "POSITION_HAS_DEPENDENCIES" },
    );
  }

  if (hasClearableSetup(position._count, POSITION_HISTORICAL_KEYS)) {
    await purgePositionSetupOnly(tx, companyId, positionId);
  }

  await purgePositionStructuralIntervals(tx, companyId, positionId);

  return tx.position.delete({
    where: { id: positionId, companyId },
    select: { id: true, title: true, positionCode: true },
  });
};

export const hardDeleteJobInTx = async (tx, companyId, jobId) => {
  const history = await assessEntityStructuralHistory(tx, "job", companyId, jobId);
  if (history.hasStructuralHistory) {
    throwStructuralHistoryBlocksHardDelete("شغل", "JOB_STRUCTURAL_HISTORY");
  }

  const job = await tx.job.findFirst({
    where: { id: jobId, companyId },
    select: jobHardDeleteSelect,
  });
  if (!job) {
    throw createError("شغل پیدا نشد", 404, "JOB_NOT_FOUND");
  }

  const childJobs = await tx.job.findMany({
    where: { parentJobId: jobId, companyId },
    select: { id: true },
  });
  if (childJobs.length > 0) {
    throwLifecycleBlockers(
      [{ key: "childJobs", count: childJobs.length, label: JOB_DEPENDENCY_LABELS.childJobs }],
      {
        entityLabel: "حذف دائمی شغل",
        code: "JOB_HAS_CHILDREN",
        deactivateHint: true,
      },
    );
  }

  if (hasHistorical(job._count, JOB_HISTORICAL_KEYS)) {
    throwLifecycleBlockers(
      listBlockers(
        Object.entries(job._count)
          .filter(([key]) => JOB_HISTORICAL_KEYS.has(key))
          .map(([key, count]) => ({
            key,
            count,
            label: JOB_DEPENDENCY_LABELS[key] ?? key,
          })),
      ),
      { entityLabel: "حذف دائمی شغل", code: "JOB_HAS_DEPENDENCIES" },
    );
  }

  if (hasClearableSetup(job._count, JOB_HISTORICAL_KEYS)) {
    await purgeJobSetupOnly(tx, companyId, jobId);
  }

  await purgeJobStructuralIntervals(tx, companyId, jobId);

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

  const history = await assessEntityStructuralHistory(
    tx,
    "department",
    companyId,
    departmentId,
  );
  if (history.hasStructuralHistory) {
    throwStructuralHistoryBlocksHardDelete("واحد سازمانی", "DEPARTMENT_STRUCTURAL_HISTORY");
  }

  const [childCount, positionCount, workAssignmentCount, profileCount] =
    await Promise.all([
      tx.department.count({ where: { parentId: departmentId, companyId } }),
      tx.position.count({ where: { departmentId: departmentId, companyId } }),
      tx.employeePositionAssignment.count({
        where: { companyId, workDepartmentId: departmentId },
      }),
      tx.entityProfile.count({
        where: { companyId, departmentId },
      }),
    ]);

  throwLifecycleBlockers(
    listBlockers([
      { key: "children", count: childCount, label: "زیرواحد" },
      { key: "positions", count: positionCount, label: "پست" },
      { key: "workAssignments", count: workAssignmentCount, label: "انتساب با واحد کاری" },
      { key: "entityProfiles", count: profileCount, label: "نسخهٔ پروفایل سازمانی" },
    ]),
    {
      entityLabel: "حذف دائمی واحد",
      code: "DEPARTMENT_HAS_DEPENDENCIES",
    },
  );

  await tx.departmentCompetencyPropagation.deleteMany({
    where: { departmentId, companyId },
  });
  await tx.departmentCompetency.deleteMany({
    where: { departmentId, companyId },
  });
  await purgeDepartmentStructuralIntervals(tx, companyId, departmentId);

  await tx.department.delete({
    where: { id: departmentId },
  });

  return { id: departmentId, name: department.name };
};

export const hardDeleteJobFamilyInTx = async (tx, companyId, jobFamilyId) => {
  const history = await assessEntityStructuralHistory(
    tx,
    "jobFamily",
    companyId,
    jobFamilyId,
  );
  if (history.hasStructuralHistory) {
    throwStructuralHistoryBlocksHardDelete("خانواده شغل", "JOB_FAMILY_STRUCTURAL_HISTORY");
  }

  const row = await tx.jobFamily.findFirst({
    where: { id: jobFamilyId, companyId },
    select: {
      id: true,
      name: true,
      _count: {
        select: { jobs: true, children: true },
      },
    },
  });
  if (!row) {
    throw createError("نوع شغل پیدا نشد", 404, "JOB_FAMILY_NOT_FOUND");
  }

  throwLifecycleBlockers(
    listBlockers([
      { key: "jobs", count: row._count.jobs, label: "شغل وابسته" },
      { key: "children", count: row._count.children, label: "زیرمجموعه" },
    ]),
    {
      entityLabel: "حذف دائمی خانواده شغل",
      code: "JOB_FAMILY_HAS_DEPENDENCIES",
    },
  );

  await tx.jobFamilyStructureInterval.deleteMany({
    where: { companyId, jobFamilyId },
  });

  return tx.jobFamily.delete({
    where: { id_companyId: { id: jobFamilyId, companyId } },
    select: { id: true, name: true },
  });
};

export const hardDeleteJobLevelInTx = async (tx, companyId, jobLevelId) => {
  const history = await assessEntityStructuralHistory(
    tx,
    "jobLevel",
    companyId,
    jobLevelId,
  );
  if (history.hasStructuralHistory) {
    throwStructuralHistoryBlocksHardDelete("سطح شغل", "JOB_LEVEL_STRUCTURAL_HISTORY");
  }

  const row = await tx.jobLevel.findFirst({
    where: { id: jobLevelId, companyId },
    select: {
      id: true,
      name: true,
      _count: { select: { jobs: true } },
    },
  });
  if (!row) {
    throw createError("سطح شغل پیدا نشد", 404, "JOB_LEVEL_NOT_FOUND");
  }

  throwLifecycleBlockers(
    listBlockers([{ key: "jobs", count: row._count.jobs, label: "شغل وابسته" }]),
    {
      entityLabel: "حذف دائمی سطح شغل",
      code: "JOB_LEVEL_HAS_DEPENDENCIES",
    },
  );

  await tx.jobLevelStructureInterval.deleteMany({
    where: { companyId, jobLevelId },
  });

  return tx.jobLevel.delete({
    where: { id_companyId: { id: jobLevelId, companyId } },
    select: { id: true, name: true },
  });
};

export const hardDeleteOrgLevelInTx = async (tx, companyId, levelId) => {
  const history = await assessEntityStructuralHistory(tx, "orgLevel", companyId, levelId);
  if (history.hasStructuralHistory) {
    throwStructuralHistoryBlocksHardDelete("رده سازمانی واحد", "ORG_LEVEL_STRUCTURAL_HISTORY");
  }

  const inUse = await tx.department.count({
    where: { companyId, organizationalLevelId: levelId },
  });
  throwLifecycleBlockers(
    listBlockers([{ key: "departments", count: inUse, label: "واحد سازمانی" }]),
    {
      entityLabel: "حذف دائمی رده سازمانی",
      code: "ORGANIZATIONAL_LEVEL_IN_USE",
      deactivateHint: false,
    },
  );

  await tx.departmentOrganizationalLevelInterval.deleteMany({
    where: { companyId, levelId },
  });

  await tx.departmentOrganizationalLevel.delete({ where: { id: levelId } });
  return { id: levelId };
};