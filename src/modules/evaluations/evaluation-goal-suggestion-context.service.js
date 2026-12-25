import { createError } from "../../errors/error.js";
import {
  resolvePrimaryJobAssignment,
  resolvePrimaryPositionAssignment,
} from "../profile-resolution/assignment-resolution.js";
import {
  buildOwnerDescriptors,
  loadProfilesEffectiveOnDate,
} from "../profile-resolution/profile-resolution.shared.js";

const GOAL_SCOPES = new Set(["COMPANY", "DEPARTMENT", "POSITION", "JOB"]);

/** Top-level keys allowed in the JSON sent to the goals AI model. */
export const EVALUATION_GOAL_AI_INPUT_KEYS = [
  "education",
  "workExperience",
  "trainingAndCourses",
  "job",
  "position",
  "jobGoals",
  "positionGoals",
  "companyGoals",
  "departmentGoals",
  "userPrompt",
  "goalCount",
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
  return pruneEmptyContext({
    title,
    description: trimOrUndefined(row.description),
  });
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
    return {};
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

  return pruneEmptyContext({
    companyGoals,
    departmentGoals,
    positionGoals,
    jobGoals,
  });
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

/**
 * Whitelist-only DTO for the evaluation goals AI user message JSON.
 */
export const buildEvaluationGoalAiInputDto = (parts) => {
  const dto = pruneEmptyContext({
    education: parts.education,
    workExperience: parts.workExperience,
    trainingAndCourses: parts.trainingAndCourses,
    job: parts.jobTitle
      ? pruneEmptyContext({ title: parts.jobTitle })
      : undefined,
    position: parts.positionTitle
      ? pruneEmptyContext({ title: parts.positionTitle })
      : undefined,
    jobGoals: parts.jobGoals,
    positionGoals: parts.positionGoals,
    companyGoals: parts.companyGoals,
    departmentGoals: parts.departmentGoals,
    userPrompt: parts.userPrompt,
    goalCount: parts.goalCount,
  });
  assertEvaluationGoalAiInputShape(dto ?? { goalCount: parts.goalCount });
  return dto ?? { goalCount: parts.goalCount };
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
  if (payload.job && Object.keys(payload.job).some((k) => k !== "title")) {
    throw new Error("job may only contain title");
  }
  if (
    payload.position &&
    Object.keys(payload.position).some((k) => k !== "title")
  ) {
    throw new Error("position may only contain title");
  }
  for (const listKey of [
    "companyGoals",
    "departmentGoals",
    "positionGoals",
    "jobGoals",
  ]) {
    const list = payload[listKey];
    if (!list) continue;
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
  const positionTitle = trimOrUndefined(primaryPosition?.position?.title);
  const jobTitle = trimOrUndefined(primaryJob?.job?.title);

  const ownerContext = {
    companyId,
    employeeId: employee.id,
    departmentId: workDepartmentId,
    positionId: primaryPosition?.positionId ?? null,
    jobId: primaryJob?.jobId ?? null,
  };

  const scopedGoals = await loadScopedGoalsForAi(
    prisma,
    companyId,
    ownerContext,
    asOfDate,
  );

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
    education: education.length > 0 ? education : undefined,
    workExperience: workExperience.length > 0 ? workExperience : undefined,
    trainingAndCourses:
      trainingAndCourses.length > 0 ? trainingAndCourses : undefined,
    jobTitle,
    positionTitle,
    jobGoals: scopedGoals?.jobGoals,
    positionGoals: scopedGoals?.positionGoals,
    companyGoals: scopedGoals?.companyGoals,
    departmentGoals: scopedGoals?.departmentGoals,
    userPrompt: trimOrUndefined(userPrompt),
    goalCount: boundedGoalCount,
  });
};