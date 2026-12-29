import { createError } from "../../errors/error.js";
import {
  resolvePrimaryJobAssignment,
  resolvePrimaryPositionAssignment,
} from "../profile-resolution/assignment-resolution.js";
import {
  buildOwnerDescriptors,
  loadProfilesEffectiveOnDate,
} from "../profile-resolution/profile-resolution.shared.js";
import { operationalPositionRelationWhereOnDate } from "../positions/position-relation-interval.js";

const GOAL_SCOPES = new Set(["COMPANY", "DEPARTMENT", "POSITION", "JOB"]);

/** Top-level keys allowed in the JSON sent to the goals AI model. */
export const EVALUATION_GOAL_AI_INPUT_KEYS = [
  "employee",
  "department",
  "job",
  "position",
  "company",
  "companyGoals",
  "departmentGoals",
  "positionGoals",
  "jobGoals",
  "userPrompt",
  "goalCount",
];

export const EVALUATION_GOAL_AI_EMPLOYEE_KEYS = [
  "education",
  "workExperience",
  "trainingAndCourses",
];

export const EVALUATION_GOAL_AI_DEPARTMENT_KEYS = [
  "name",
  "parentUnitName",
  "unitType",
  "organizationalLevel",
  "mission",
  "process",
  "description",
  "supplementaryDescription",
];

export const EVALUATION_GOAL_AI_JOB_KEYS = [
  "title",
  "category",
  "level",
  "purpose",
  "description",
  "qualificationConditions",
];

export const EVALUATION_GOAL_AI_POSITION_KEYS = [
  "parentPositionTitle",
  "title",
  "level",
  "purpose",
  "description",
];

export const EVALUATION_GOAL_AI_COMPANY_KEYS = [
  "activityRegion",
  "strategicGoals",
  "mission",
  "vision",
  "kpi",
];

export const EVALUATION_GOAL_AI_ACTIVITY_REGION_KEYS = [
  "region",
  "country",
  "province",
];

const goalDefinitionSelect = {
  id: true,
  title: true,
  description: true,
  profile: {
    select: {
      scope: true,
      companyId: true,
      status: true,
      departmentId: true,
    },
  },
};

const toDateString = (value) => {
  if (!value) {
    return undefined;
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
};

const trimOrUndefined = (value) => {
  if (value == null) {
    return undefined;
  }
  const text = String(value).trim();
  return text === "" ? undefined : text;
};

/** Null for missing or blank strings (structured entity sections). */
export const nullOrTrimmed = (value) => {
  if (value == null) {
    return null;
  }
  const text = String(value).trim();
  return text === "" ? null : text;
};

const nullRecord = (keys) =>
  Object.fromEntries(keys.map((key) => [key, null]));

export const emptyDepartmentSection = () =>
  nullRecord(EVALUATION_GOAL_AI_DEPARTMENT_KEYS);

export const emptyJobSection = () => nullRecord(EVALUATION_GOAL_AI_JOB_KEYS);

export const emptyPositionSection = () =>
  nullRecord(EVALUATION_GOAL_AI_POSITION_KEYS);

export const emptyCompanySection = () => ({
  activityRegion: nullRecord(EVALUATION_GOAL_AI_ACTIVITY_REGION_KEYS),
  strategicGoals: null,
  mission: null,
  vision: null,
  kpi: null,
});

const formatOrgLevelLabel = (level) => {
  if (!level?.name) {
    return null;
  }
  if (level.rank != null && Number.isFinite(Number(level.rank))) {
    return `${level.name} (${level.rank})`;
  }
  return level.name;
};

const formatPositionLevel = (managementLevel, positionType) => {
  const parts = [];
  if (managementLevel) {
    parts.push(String(managementLevel));
  }
  if (positionType) {
    parts.push(String(positionType));
  }
  return parts.length > 0 ? parts.join(" / ") : null;
};

/** Drops null, empty strings, empty objects, and empty arrays recursively. */
export const pruneEmptyContext = (value) => {
  if (value == null) {
    return undefined;
  }
  if (typeof value === "string") {
    return trimOrUndefined(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return toDateString(value);
  }
  if (Array.isArray(value)) {
    const items = value
      .map((item) => pruneEmptyContext(item))
      .filter((item) => item !== undefined);
    return items.length > 0 ? items : undefined;
  }
  if (typeof value === "object") {
    const output = {};
    for (const [key, nested] of Object.entries(value)) {
      const pruned = pruneEmptyContext(nested);
      if (pruned !== undefined) {
        output[key] = pruned;
      }
    }
    return Object.keys(output).length > 0 ? output : undefined;
  }
  return undefined;
};

const mapGoalTitleDescriptionForAi = (row) => {
  const title = trimOrUndefined(row.title);
  if (!title) {
    return null;
  }
  return {
    title,
    description: nullOrTrimmed(row.description),
  };
};

const loadScopedGoalsForAi = async (prisma, companyId, ownerContext, asOfDate) => {
  const descriptors = buildOwnerDescriptors(ownerContext).filter((item) =>
    GOAL_SCOPES.has(item.scope),
  );
  const profileByScopeOwner = await loadProfilesEffectiveOnDate(
    prisma,
    descriptors,
    asOfDate,
  );

  const profileIds = descriptors
    .map((descriptor) => {
      const profile = profileByScopeOwner.get(
        `${descriptor.scope}:${descriptor.ownerId}`,
      );
      return profile?.id ?? null;
    })
    .filter(Boolean);

  if (profileIds.length === 0) {
    return {
      companyGoals: [],
      departmentGoals: [],
      positionGoals: [],
      jobGoals: [],
    };
  }

  const rows = await prisma.performanceGoalDefinition.findMany({
    where: {
      companyId,
      profileId: { in: profileIds },
      status: "ACTIVE",
    },
    select: goalDefinitionSelect,
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });

  const companyGoals = [];
  const departmentGoals = [];
  const positionGoals = [];
  const jobGoals = [];

  for (const row of rows) {
    if (
      !row.profile ||
      (row.profile.status !== "ACTIVE" && row.profile.status !== "SUPERSEDED") ||
      row.profile.companyId !== companyId
    ) {
      continue;
    }
    const mapped = mapGoalTitleDescriptionForAi(row);
    if (!mapped) {
      continue;
    }
    switch (row.profile.scope) {
      case "COMPANY":
        companyGoals.push(mapped);
        break;
      case "DEPARTMENT":
        departmentGoals.push(mapped);
        break;
      case "POSITION":
        positionGoals.push(mapped);
        break;
      case "JOB":
        jobGoals.push(mapped);
        break;
      default:
        break;
    }
  }

  return {
    companyGoals,
    departmentGoals,
    positionGoals,
    jobGoals,
  };
};

const mapEducationRow = (row) =>
  pruneEmptyContext({
    degree: row.degree,
    fieldOfStudy: row.fieldOfStudy,
    institution: row.institution,
    country: row.country,
    startDate: toDateString(row.startDate),
    endDate: toDateString(row.endDate),
    grade: row.grade,
    description: row.description,
  });

const mapExperienceRow = (row) =>
  pruneEmptyContext({
    experienceType: row.experienceType,
    companyName: row.companyName,
    jobTitle: row.jobTitle,
    startDate: toDateString(row.startDate),
    endDate: toDateString(row.endDate),
    responsibilities: row.responsibilities,
    achievements: row.achievements,
    isCurrent: row.isCurrent ? true : undefined,
  });

const mapTrainingRow = (row) =>
  pruneEmptyContext({
    title: row.title,
    level: row.level,
    duration: row.duration ?? undefined,
    certificateType:
      row.certificateType && row.certificateType !== "NONE"
        ? row.certificateType
        : undefined,
    date: toDateString(row.date),
  });

export const mapDepartmentRowForGoalAi = (row) => {
  if (!row) {
    return emptyDepartmentSection();
  }
  return {
    name: nullOrTrimmed(row.name),
    parentUnitName: nullOrTrimmed(row.parent?.name),
    unitType: row.unitRole ?? null,
    organizationalLevel: formatOrgLevelLabel(row.organizationalLevel),
    mission: nullOrTrimmed(row.mission),
    process: nullOrTrimmed(row.process),
    description: nullOrTrimmed(row.description),
    supplementaryDescription: nullOrTrimmed(row.supplementaryDescription),
  };
};

export const mapJobRowForGoalAi = (row) => {
  if (!row) {
    return emptyJobSection();
  }
  const category =
    nullOrTrimmed(row.jobFamily?.name) ?? nullOrTrimmed(row.employmentCategory);
  return {
    title: nullOrTrimmed(row.title),
    category,
    level: formatOrgLevelLabel(row.jobLevel),
    purpose: nullOrTrimmed(row.purpose),
    description: nullOrTrimmed(row.supplementaryDescription),
    qualificationConditions: nullOrTrimmed(row.qualificationConditions),
  };
};

export const mapPositionRowForGoalAi = (row, parentPositionTitle = null) => {
  if (!row) {
    return emptyPositionSection();
  }
  return {
    parentPositionTitle: nullOrTrimmed(parentPositionTitle),
    title: nullOrTrimmed(row.title),
    level: formatPositionLevel(row.managementLevel, row.positionType),
    purpose: nullOrTrimmed(row.purpose),
    description: nullOrTrimmed(row.description),
  };
};

export const mapCompanyRowForGoalAi = (row) => {
  if (!row) {
    return emptyCompanySection();
  }
  return {
    activityRegion: {
      region: row.region ?? null,
      country: nullOrTrimmed(row.country),
      province: nullOrTrimmed(row.province),
    },
    strategicGoals: nullOrTrimmed(row.strategicGoals),
    mission: nullOrTrimmed(row.mission),
    vision: nullOrTrimmed(row.vision),
    kpi: nullOrTrimmed(row.kpi),
  };
};

export async function loadWorkDepartmentForGoalAi(
  prisma,
  companyId,
  departmentId,
) {
  if (!departmentId) {
    return emptyDepartmentSection();
  }
  const row = await prisma.department.findFirst({
    where: { id: departmentId, companyId, status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      unitRole: true,
      mission: true,
      process: true,
      description: true,
      supplementaryDescription: true,
      parent: { select: { name: true } },
      organizationalLevel: { select: { name: true, rank: true } },
    },
  });
  return mapDepartmentRowForGoalAi(row);
}

export async function loadJobForGoalAi(prisma, companyId, jobId) {
  if (!jobId) {
    return emptyJobSection();
  }
  const row = await prisma.job.findFirst({
    where: { id: jobId, companyId, status: "ACTIVE" },
    select: {
      title: true,
      purpose: true,
      supplementaryDescription: true,
      qualificationConditions: true,
      employmentCategory: true,
      jobFamily: { select: { name: true } },
      jobLevel: { select: { name: true, rank: true } },
    },
  });
  return mapJobRowForGoalAi(row);
}

export async function loadPositionForGoalAi(
  prisma,
  companyId,
  positionId,
  asOfDate,
) {
  if (!positionId) {
    return emptyPositionSection();
  }
  const row = await prisma.position.findFirst({
    where: { id: positionId, companyId, status: "ACTIVE" },
    select: {
      title: true,
      purpose: true,
      description: true,
      managementLevel: true,
      positionType: true,
    },
  });
  if (!row) {
    return emptyPositionSection();
  }

  const relations = await prisma.positionRelation.findMany({
    where: {
      companyId,
      childPositionId: positionId,
      relationType: "MANAGERIAL",
      isPrimary: true,
      ...operationalPositionRelationWhereOnDate(asOfDate),
    },
    select: {
      parentPosition: { select: { title: true } },
    },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
    take: 1,
  });

  const parentPositionTitle = relations[0]?.parentPosition?.title ?? null;
  return mapPositionRowForGoalAi(row, parentPositionTitle);
}

export async function loadCompanyForGoalAi(prisma, companyId) {
  const row = await prisma.company.findFirst({
    where: { id: companyId },
    select: {
      region: true,
      country: true,
      province: true,
      strategicGoals: true,
      mission: true,
      vision: true,
      kpi: true,
    },
  });
  return mapCompanyRowForGoalAi(row);
};

const assertSectionKeys = (section, allowedKeys, label) => {
  if (!section || typeof section !== "object" || Array.isArray(section)) {
    throw new Error(`${label} must be an object`);
  }
  for (const key of Object.keys(section)) {
    if (!allowedKeys.includes(key)) {
      throw new Error(`Forbidden field in ${label}: ${key}`);
    }
  }
};

/**
 * Whitelist-only DTO for the evaluation goals AI user message JSON.
 */
export const buildEvaluationGoalAiInputDto = (parts) => {
  const dto = {
    employee: {
      education: parts.education ?? [],
      workExperience: parts.workExperience ?? [],
      trainingAndCourses: parts.trainingAndCourses ?? [],
    },
    department: parts.department ?? emptyDepartmentSection(),
    job: parts.job ?? emptyJobSection(),
    position: parts.position ?? emptyPositionSection(),
    company: parts.company ?? emptyCompanySection(),
    companyGoals: parts.companyGoals ?? [],
    departmentGoals: parts.departmentGoals ?? [],
    positionGoals: parts.positionGoals ?? [],
    jobGoals: parts.jobGoals ?? [],
    userPrompt: nullOrTrimmed(parts.userPrompt),
    goalCount: parts.goalCount,
  };
  assertEvaluationGoalAiInputShape(dto);
  return dto;
};

export const assertEvaluationGoalAiInputShape = (payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("AI goal input must be an object");
  }
  for (const key of Object.keys(payload)) {
    if (!EVALUATION_GOAL_AI_INPUT_KEYS.includes(key)) {
      throw new Error(`Forbidden AI input key: ${key}`);
    }
  }

  assertSectionKeys(payload.employee, EVALUATION_GOAL_AI_EMPLOYEE_KEYS, "employee");
  for (const listKey of EVALUATION_GOAL_AI_EMPLOYEE_KEYS) {
    if (!Array.isArray(payload.employee[listKey])) {
      throw new Error(`employee.${listKey} must be an array`);
    }
  }

  assertSectionKeys(
    payload.department,
    EVALUATION_GOAL_AI_DEPARTMENT_KEYS,
    "department",
  );
  assertSectionKeys(payload.job, EVALUATION_GOAL_AI_JOB_KEYS, "job");
  assertSectionKeys(
    payload.position,
    EVALUATION_GOAL_AI_POSITION_KEYS,
    "position",
  );
  assertSectionKeys(payload.company, EVALUATION_GOAL_AI_COMPANY_KEYS, "company");
  assertSectionKeys(
    payload.company.activityRegion,
    EVALUATION_GOAL_AI_ACTIVITY_REGION_KEYS,
    "company.activityRegion",
  );

  for (const listKey of [
    "companyGoals",
    "departmentGoals",
    "positionGoals",
    "jobGoals",
  ]) {
    const list = payload[listKey];
    if (!Array.isArray(list)) {
      throw new Error(`${listKey} must be an array`);
    }
    for (const item of list) {
      if (!item || typeof item !== "object") {
        throw new Error(`${listKey} items must be objects`);
      }
      for (const k of Object.keys(item)) {
        if (k !== "title" && k !== "description") {
          throw new Error(`Forbidden field in ${listKey}: ${k}`);
        }
      }
    }
  }
};

/**
 * Builds whitelisted JSON context for evaluation goal suggestions.
 * Database reads stay scoped to companyId and the assignment evaluatee.
 */
export const buildEvaluationGoalSuggestionContext = async (
  prisma,
  { companyId, assignment, userPrompt = "", goalCount = 4 },
) => {
  if (!assignment?.evaluateeEmployeeId) {
    throw createError(
      "ارزیابی‌شونده برای این تخصیص مشخص نیست",
      422,
      "EVALUATEE_REQUIRED",
    );
  }

  const asOfDate = new Date();
  const boundedGoalCount = Math.min(Math.max(Number(goalCount) || 4, 2), 20);

  const employee = await prisma.employee.findFirst({
    where: { id: assignment.evaluateeEmployeeId, companyId },
    select: { id: true },
  });

  if (!employee) {
    throw createError(
      "کارمند ارزیابی‌شونده در این شرکت یافت نشد",
      404,
      "EVALUATEE_NOT_FOUND",
    );
  }

  const [educations, experiences, trainings, primaryPosition, primaryJob] =
    await Promise.all([
      prisma.employeeEducation.findMany({
        where: { employeeId: employee.id },
        orderBy: [{ startDate: "desc" }, { id: "asc" }],
      }),
      prisma.employeeExperience.findMany({
        where: { employeeId: employee.id },
        orderBy: [{ startDate: "desc" }, { id: "asc" }],
      }),
      prisma.employeeTraining.findMany({
        where: { employeeId: employee.id },
        orderBy: [{ date: "desc" }, { id: "asc" }],
      }),
      resolvePrimaryPositionAssignment(prisma, {
        companyId,
        employeeId: employee.id,
        asOfDate,
      }),
      resolvePrimaryJobAssignment(prisma, {
        companyId,
        employeeId: employee.id,
        asOfDate,
      }),
    ]);

  const workDepartmentId = primaryPosition?.workDepartmentId ?? null;
  const positionId = primaryPosition?.positionId ?? null;
  const jobId = primaryJob?.jobId ?? null;

  const ownerContext = {
    companyId,
    employeeId: employee.id,
    departmentId: workDepartmentId,
    positionId,
    jobId,
  };

  const [company, department, job, position, scopedGoals] = await Promise.all([
    loadCompanyForGoalAi(prisma, companyId),
    loadWorkDepartmentForGoalAi(prisma, companyId, workDepartmentId),
    loadJobForGoalAi(prisma, companyId, jobId),
    loadPositionForGoalAi(prisma, companyId, positionId, asOfDate),
    loadScopedGoalsForAi(prisma, companyId, ownerContext, asOfDate),
  ]);

  const education = educations
    .map(mapEducationRow)
    .filter((row) => row !== undefined);
  const workExperience = experiences
    .map(mapExperienceRow)
    .filter((row) => row !== undefined);
  const trainingAndCourses = trainings
    .map(mapTrainingRow)
    .filter((row) => row !== undefined);

  return buildEvaluationGoalAiInputDto({
    education,
    workExperience,
    trainingAndCourses,
    department,
    job,
    position,
    company,
    companyGoals: scopedGoals.companyGoals,
    departmentGoals: scopedGoals.departmentGoals,
    positionGoals: scopedGoals.positionGoals,
    jobGoals: scopedGoals.jobGoals,
    userPrompt: trimOrUndefined(userPrompt),
    goalCount: boundedGoalCount,
  });
};