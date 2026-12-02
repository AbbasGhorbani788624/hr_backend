import { createError } from "../../errors/error.js";
import { formatDate, parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText } from "../../utils/text.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const DAYS_PER_YEAR = 365.2425;

const asUtcDate = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
};

const todayUtc = () => asUtcDate(new Date());

const previousDateOnly = (isoDate) => {
  const date = parseDate(isoDate);
  date.setUTCDate(date.getUTCDate() - 1);
  return formatDate(date);
};

export const resolveJobChangeEndDate = (assignmentStartDate, effectiveDate) => {
  const start = formatDate(assignmentStartDate);
  if (!effectiveDate || effectiveDate <= start) {
    throw createError(
      "تاریخ مؤثر تغییر شغل باید بعد از تاریخ شروع این سابقه باشد",
      400,
      "INVALID_JOB_CHANGE_EFFECTIVE_DATE",
    );
  }
  const endDate = previousDateOnly(effectiveDate);
  if (endDate < start) {
    throw createError(
      "بازهٔ خاتمهٔ سابقه قبلی با تاریخ شروع آن سازگار نیست",
      400,
      "INVALID_JOB_CHANGE_DATE_RANGE",
    );
  }
  return endDate;
};

const roundExperienceYears = (days) =>
  Math.round((days / DAYS_PER_YEAR) * 100) / 100;

const assignmentRange = (assignment, today) => {
  const startDate = asUtcDate(assignment.startDate);
  let endDate;

  if (assignment.status === "ACTIVE") {
    endDate = today;
  } else if (assignment.status === "INACTIVE" && assignment.endDate) {
    endDate = asUtcDate(assignment.endDate);
  } else {
    throw createError(
      "برای سابقه غیرفعال، تاریخ پایان الزامی است",
      409,
      "JOB_ASSIGNMENT_END_DATE_REQUIRED",
    );
  }

  if (endDate < startDate) {
    if (assignment.status === "ACTIVE") return null;

    throw createError(
      "تاریخ پایان سابقه شغلی نمی‌تواند قبل از تاریخ شروع باشد",
      409,
      "INVALID_JOB_ASSIGNMENT_DATES",
    );
  }

  return { startDate, endDate };
};

export const calculateJobExperienceYears = (
  assignments,
  today = new Date(),
) => {
  const currentDate = asUtcDate(today);
  const ranges = assignments
    .map((assignment) => assignmentRange(assignment, currentDate))
    .filter(Boolean)
    .sort((left, right) => left.startDate - right.startDate);

  if (ranges.length === 0) return 0;

  let totalDays = 0;
  let rangeStart = ranges[0].startDate;
  let rangeEnd = ranges[0].endDate;

  for (const range of ranges.slice(1)) {
    const nextDayAfterRangeEnd = new Date(
      rangeEnd.getTime() + DAY_IN_MILLISECONDS,
    );

    if (range.startDate <= nextDayAfterRangeEnd) {
      if (range.endDate > rangeEnd) rangeEnd = range.endDate;
      continue;
    }

    totalDays +=
      Math.floor((rangeEnd - rangeStart) / DAY_IN_MILLISECONDS) + 1;
    rangeStart = range.startDate;
    rangeEnd = range.endDate;
  }

  totalDays += Math.floor((rangeEnd - rangeStart) / DAY_IN_MILLISECONDS) + 1;

  return roundExperienceYears(totalDays);
};

const jobCompetencySelect = {
  competencyId: true,
  requiredLevelId: true,
  importance: true,
  weight: true,
  description: true,
  requiredLevel: {
    select: {
      id: true,
      level: true,
      title: true,
      description: true,
    },
  },
  competency: {
    select: {
      id: true,
      name: true,
      description: true,
      competencyType: true,
      status: true,
      levels: {
        orderBy: [{ level: "asc" }, { id: "asc" }],
        select: {
          id: true,
          level: true,
          title: true,
          description: true,
          behavioralIndicators: true,
        },
      },
    },
  },
};

const jobSelect = {
  id: true,
  code: true,
  title: true,
  description: true,
  purpose: true,
  employmentCategory: true,
  status: true,
  competencies: {
    where: {
      competency: {
        status: "ACTIVE",
      },
    },
    orderBy: [{ competency: { name: "asc" } }, { id: "asc" }],
    select: jobCompetencySelect,
  },
};

const performanceEntrySelect = {
  id: true,
  title: true,
  description: true,
  expectedResult: true,
  actualResult: true,
  selfScore: true,
  periodStart: true,
  periodEnd: true,
  evidenceFileId: true,
  evidenceFile: {
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
    },
  },
};

const competencyEntrySelect = {
  id: true,
  competencyId: true,
  evidence: true,
  source: true,
  competency: {
    select: {
      id: true,
      name: true,
      description: true,
      competencyType: true,
    },
  },
  selfLevel: {
    select: {
      id: true,
      level: true,
      title: true,
      description: true,
    },
  },
};

const assignmentSelect = {
  id: true,
  jobId: true,
  isPrimary: true,
  proficiencyLevel: true,
  startDate: true,
  endDate: true,
  status: true,
  description: true,
  job: {
    select: jobSelect,
  },
  profileSections: {
    where: {
      subject: "JOB",
    },
    select: {
      id: true,
      kind: true,
      description: true,
      performanceEntries: {
        orderBy: [{ periodStart: "asc" }, { id: "asc" }],
        select: performanceEntrySelect,
      },
      competencyEntries: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: competencyEntrySelect,
      },
    },
  },
};

const mapJobCompetency = (item) => ({
  competencyId: item.competencyId,
  name: item.competency.name,
  description: item.competency.description,
  competencyType: item.competency.competencyType,
  requiredLevelId: item.requiredLevelId,
  requiredLevel: item.requiredLevel,
  importance: item.importance,
  weight: item.weight == null ? null : Number(item.weight),
  descriptionForJob: item.description,
  levels: item.competency.levels,
});

const mapJob = (job) => ({
  id: job.id,
  code: job.code,
  title: job.title,
  description: job.description,
  purpose: job.purpose,
  employmentCategory: job.employmentCategory,
  status: job.status,
  competencies: job.competencies.map(mapJobCompetency),
});

const mapAssignment = (assignment, totalExperienceYears, today) => {
  const performanceSection = assignment.profileSections.find(
    (section) => section.kind === "PERFORMANCE",
  );
  const competencySection = assignment.profileSections.find(
    (section) => section.kind === "COMPETENCY",
  );

  return {
    id: assignment.id,
    jobId: assignment.jobId,
    isPrimary: assignment.isPrimary,
    proficiencyLevel: assignment.proficiencyLevel,
    startDate: formatDate(assignment.startDate),
    endDate: formatDate(assignment.endDate),
    status: assignment.status,
    description: assignment.description,
    experienceYears: calculateJobExperienceYears([assignment], today),
    totalExperienceYears,
    job: mapJob(assignment.job),
    performance: {
      description: performanceSection?.description ?? null,
      performances: (performanceSection?.performanceEntries ?? []).map(
        (item) => ({
          id: item.id,
          title: item.title,
          description: item.description,
          expectedResult: item.expectedResult,
          actualResult: item.actualResult,
          selfScore: item.selfScore == null ? null : Number(item.selfScore),
          periodStart: formatDate(item.periodStart),
          periodEnd: formatDate(item.periodEnd),
          evidenceFileId: item.evidenceFileId,
          evidenceFile: item.evidenceFile
            ? {
                ...item.evidenceFile,
                fileSize: item.evidenceFile.fileSize?.toString() ?? null,
              }
            : null,
        }),
      ),
    },
    competencies: {
      description: competencySection?.description ?? null,
      competencies: (competencySection?.competencyEntries ?? []).map(
        (item) => ({
          id: item.id,
          competencyId: item.competencyId,
          competencyName: item.competency.name,
          competencyDescription: item.competency.description,
          competencyType: item.competency.competencyType,
          selfLevelId: item.selfLevel.id,
          selfLevel: item.selfLevel.level,
          selfLevelTitle: item.selfLevel.title,
          selfLevelDescription: item.selfLevel.description,
          evidence: item.evidence,
          source: item.source,
        }),
      ),
    },
  };
};

const handleDatabaseError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "اطلاعات تکراری است و امکان ثبت آن وجود ندارد",
      409,
      "DUPLICATE_JOB_PROFILE_DATA",
    );
  }

  if (error?.code === "P2003") {
    throw createError(
      "یکی از اطلاعات انتخاب‌شده معتبر نیست یا متعلق به شرکت شما نیست",
      400,
      "INVALID_JOB_PROFILE_REFERENCE",
    );
  }

  if (error?.code === "P2004") {
    const databaseError = String(error.meta?.database_error ?? "");

    if (databaseError.includes("employee_job_assignments")) {
      throw createError(
        "بازه این سابقه با یک انتساب شغلی فعال دیگر تداخل دارد",
        409,
        "JOB_ASSIGNMENT_CONFLICT",
      );
    }

    throw createError(
      "اطلاعات با یکی از محدودیت‌های سابقه شغلی سازگار نیست",
      409,
      "JOB_PROFILE_CONSTRAINT_CONFLICT",
    );
  }

  if (error?.code === "P2025") {
    throw createError(
      "سابقه شغلی یا بخش پروفایل پیدا نشد",
      404,
      "JOB_PROFILE_NOT_FOUND",
    );
  }

  if (error?.code === "P2034") {
    throw createError(
      "تداخل در عملیات هم‌زمان رخ داده است. دوباره تلاش کنید",
      409,
      "JOB_PROFILE_TRANSACTION_CONFLICT",
    );
  }

  throw error;
};

const validateDateRange = (startDate, endDate) => {
  if (endDate && endDate < startDate) {
    throw createError(
      "تاریخ پایان سابقه شغلی نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_JOB_ASSIGNMENT_DATES",
    );
  }
};

const normalizeAssignmentState = (input, current = null) => {
  const startDate = hasOwn(input, "startDate")
    ? parseDate(input.startDate)
    : current?.startDate;
  let endDate = hasOwn(input, "endDate")
    ? parseDate(input.endDate)
    : (current?.endDate ?? null);
  const status = input.status ?? current?.status ?? "ACTIVE";
  let isPrimary = input.isPrimary ?? current?.isPrimary ?? false;

  if (
    current &&
    status === "INACTIVE" &&
    current.status !== "INACTIVE" &&
    !hasOwn(input, "endDate") &&
    !endDate
  ) {
    endDate = todayUtc();
  }

  if (
    current &&
    status === "ACTIVE" &&
    current.status !== "ACTIVE" &&
    !hasOwn(input, "endDate")
  ) {
    endDate = null;
  }

  if (status === "INACTIVE" && !endDate) {
    throw createError(
      "برای سابقه غیرفعال، تاریخ پایان الزامی است",
      400,
      "JOB_ASSIGNMENT_END_DATE_REQUIRED",
    );
  }

  if (status === "INACTIVE") {
    if (input.isPrimary === true) {
      throw createError(
        "سابقه غیرفعال نمی‌تواند شغل اصلی باشد",
        400,
        "INACTIVE_JOB_CANNOT_BE_PRIMARY",
      );
    }
    isPrimary = false;
  }

  validateDateRange(startDate, endDate);

  return { startDate, endDate, status, isPrimary };
};

const validatePerformanceEntry = (item) => {
  const periodStart = parseDate(item.periodStart);
  const periodEnd = parseDate(item.periodEnd);

  if (periodStart && periodEnd && periodEnd < periodStart) {
    throw createError(
      "تاریخ پایان دوره عملکرد نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_JOB_PERFORMANCE_PERIOD",
    );
  }

  if (
    item.selfScore != null &&
    (typeof item.selfScore !== "number" ||
      !Number.isFinite(item.selfScore) ||
      item.selfScore < 1 ||
      item.selfScore > 5)
  ) {
    throw createError(
      "امتیاز خودارزیابی باید عددی بین ۱ تا ۵ باشد",
      400,
      "INVALID_JOB_PERFORMANCE_SCORE",
    );
  }

  return {
    title: item.title.trim(),
    description: normalizeNullableText(item.description),
    expectedResult: normalizeNullableText(item.expectedResult),
    actualResult: normalizeNullableText(item.actualResult),
    selfScore: item.selfScore ?? null,
    periodStart,
    periodEnd,
    evidenceFileId: item.evidenceFileId ?? null,
  };
};

const lockEmployeeJobProfile = async (tx, employeeId) => {
  await tx.$queryRaw`
    SELECT id
    FROM employees
    WHERE id = ${employeeId}::uuid
    FOR UPDATE
  `;
};

const ensureJobSection = async (tx, context, assignment, kind) => {
  const profile = await tx.employeeProfile.upsert({
    where: {
      employeeId: context.id,
    },
    update: {},
    create: {
      companyId: context.companyId,
      employeeId: context.id,
    },
  });

  let section = await tx.profileSection.findFirst({
    where: {
      profileId: profile.id,
      companyId: context.companyId,
      employeeId: context.id,
      subject: "JOB",
      kind,
      jobAssignmentId: assignment.id,
      positionAssignmentId: null,
    },
  });

  if (!section) {
    section = await tx.profileSection.create({
      data: {
        profileId: profile.id,
        companyId: context.companyId,
        employeeId: context.id,
        subject: "JOB",
        kind,
        jobAssignmentId: assignment.id,
        positionAssignmentId: null,
        description: null,
      },
    });
  }

  return section;
};

const demoteOverlappingPrimaryAssignments = async (
  tx,
  context,
  assignmentRange,
  excludedAssignmentId = null,
) => {
  await tx.employeeJobAssignment.updateMany({
    where: {
      companyId: context.companyId,
      employeeId: context.id,
      isPrimary: true,
      status: "ACTIVE",
      ...(excludedAssignmentId
        ? {
            id: {
              not: excludedAssignmentId,
            },
          }
        : {}),
      ...(assignmentRange.endDate
        ? {
            startDate: {
              lte: assignmentRange.endDate,
            },
          }
        : {}),
      OR: [
        {
          endDate: null,
        },
        {
          endDate: {
            gte: assignmentRange.startDate,
          },
        },
      ],
    },
    data: {
      isPrimary: false,
    },
  });
};

const validateJobCompetencies = async (
  tx,
  context,
  jobId,
  items,
) => {
  const competencyIds = items.map((item) => item.competencyId);

  if (new Set(competencyIds).size !== competencyIds.length) {
    throw createError(
      "هر شایستگی برای این سابقه شغلی فقط یک‌بار می‌تواند ثبت شود",
      409,
      "DUPLICATE_JOB_COMPETENCY",
    );
  }

  const allowedCompetencies = await tx.jobCompetency.findMany({
    where: {
      companyId: context.companyId,
      jobId,
      competencyId: {
        in: competencyIds,
      },
      competency: {
        status: "ACTIVE",
      },
    },
    select: {
      competencyId: true,
    },
  });
  const allowedIds = new Set(
    allowedCompetencies.map((item) => item.competencyId),
  );

  for (const competencyId of competencyIds) {
    if (!allowedIds.has(competencyId)) {
      throw createError(
        "شایستگی انتخاب‌شده برای این شغل تعریف نشده یا فعال نیست",
        400,
        "INVALID_JOB_COMPETENCY",
      );
    }
  }

  const levels = await tx.competencyLevel.findMany({
    where: {
      id: {
        in: items.map((item) => item.selfLevelId),
      },
      competencyId: {
        in: competencyIds,
      },
    },
    select: {
      id: true,
      competencyId: true,
    },
  });
  const competencyByLevelId = new Map(
    levels.map((level) => [level.id, level.competencyId]),
  );

  for (const item of items) {
    if (competencyByLevelId.get(item.selfLevelId) !== item.competencyId) {
      throw createError(
        "سطح خوداظهاری متعلق به شایستگی انتخاب‌شده نیست",
        400,
        "INVALID_JOB_COMPETENCY_LEVEL",
      );
    }
  }

  return items.map((item) => ({
    companyId: context.companyId,
    employeeId: context.id,
    competencyId: item.competencyId,
    selfLevelId: item.selfLevelId,
    evidence: normalizeNullableText(item.evidence),
    source: "SELF_DECLARED",
  }));
};

const ensureActiveJob = async (tx, companyId, jobId) => {
  const job = await tx.job.findFirst({
    where: {
      id: jobId,
      companyId,
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  if (!job) {
    throw createError(
      "شغل انتخاب‌شده پیدا نشد یا فعال نیست",
      400,
      "INVALID_JOB",
    );
  }

  return job;
};

export const getPersonJobProfile = async (fastify, userId) => {
  const context = await getAuthenticatedEmployee(fastify.prisma, userId);
  const today = todayUtc();

  const [availableJobs, assignments] = await Promise.all([
    fastify.prisma.job.findMany({
      where: {
        companyId: context.companyId,
        status: "ACTIVE",
      },
      orderBy: [{ title: "asc" }, { code: "asc" }, { id: "asc" }],
      select: jobSelect,
    }),
    fastify.prisma.employeeJobAssignment.findMany({
      where: {
        companyId: context.companyId,
        employeeId: context.id,
      },
      orderBy: [{ startDate: "desc" }, { id: "asc" }],
      select: assignmentSelect,
    }),
  ]);

  const assignmentsByJobId = new Map();
  for (const assignment of assignments) {
    const grouped = assignmentsByJobId.get(assignment.jobId) ?? [];
    grouped.push(assignment);
    assignmentsByJobId.set(assignment.jobId, grouped);
  }

  const totalExperienceByJobId = new Map();
  for (const [jobId, jobAssignments] of assignmentsByJobId) {
    totalExperienceByJobId.set(
      jobId,
      calculateJobExperienceYears(jobAssignments, today),
    );
  }

  return {
    availableJobs: availableJobs.map(mapJob),
    assignments: assignments.map((assignment) =>
      mapAssignment(
        assignment,
        totalExperienceByJobId.get(assignment.jobId) ?? 0,
        today,
      ),
    ),
  };
};

export const createPersonJobAssignment = async (fastify, userId, input) => {
  const state = normalizeAssignmentState(input);
  const description = normalizeNullableText(input.description);

  try {
    const assignment = await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);
      await lockEmployeeJobProfile(tx, context.id);

      const job = await ensureActiveJob(tx, context.companyId, input.jobId);

      if (state.isPrimary) {
        await demoteOverlappingPrimaryAssignments(tx, context, state);
      }

      return tx.employeeJobAssignment.create({
        data: {
          companyId: context.companyId,
          employeeId: context.id,
          jobId: job.id,
          isPrimary: state.isPrimary,
          proficiencyLevel: input.proficiencyLevel ?? null,
          startDate: state.startDate,
          endDate: state.endDate,
          status: state.status,
          description,
        },
        select: {
          id: true,
        },
      });
    });

    const profile = await getPersonJobProfile(fastify, userId);
    const createdAssignment = profile.assignments.find(
      (item) => item.id === assignment.id,
    );

    if (!createdAssignment) {
      throw createError(
        "سابقه شغلی ساخته شد اما در پروفایل قابل بازیابی نیست",
        500,
        "CREATED_JOB_ASSIGNMENT_NOT_FOUND",
      );
    }

    return createdAssignment;
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const updatePersonJobAssignment = async (
  fastify,
  userId,
  assignmentId,
  input,
) => {
  try {
    await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);
      await lockEmployeeJobProfile(tx, context.id);

      const current = await tx.employeeJobAssignment.findFirst({
        where: {
          id: assignmentId,
          companyId: context.companyId,
          employeeId: context.id,
        },
        select: {
          id: true,
          jobId: true,
          isPrimary: true,
          startDate: true,
          endDate: true,
          status: true,
        },
      });

      if (!current) {
        throw createError(
          "سابقه شغلی پیدا نشد",
          404,
          "JOB_ASSIGNMENT_NOT_FOUND",
        );
      }

      if (hasOwn(input, "jobId") && input.jobId !== current.jobId) {
        throw createError(
          "تغییر شغل از طریق ویرایش سابقه مجاز نیست؛ از عملیات تغییر شغل استفاده کنید",
          409,
          "JOB_ASSIGNMENT_JOB_CHANGE_NOT_ALLOWED",
        );
      }

      const state = normalizeAssignmentState(input, current);
      const jobId = current.jobId;

      if (state.isPrimary) {
        await demoteOverlappingPrimaryAssignments(
          tx,
          context,
          state,
          current.id,
        );
      }

      await tx.employeeJobAssignment.update({
        where: {
          id: current.id,
        },
        data: {
          jobId,
          ...state,
          ...(hasOwn(input, "proficiencyLevel")
            ? { proficiencyLevel: input.proficiencyLevel }
            : {}),
          ...(hasOwn(input, "description")
            ? { description: normalizeNullableText(input.description) }
            : {}),
        },
      });
    });

    const profile = await getPersonJobProfile(fastify, userId);
    const updatedAssignment = profile.assignments.find(
      (item) => item.id === assignmentId,
    );

    if (!updatedAssignment) {
      throw createError(
        "سابقه شغلی پس از ویرایش در پروفایل پیدا نشد",
        404,
        "JOB_ASSIGNMENT_NOT_FOUND",
      );
    }

    return updatedAssignment;
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const changePersonJobAssignment = async (
  fastify,
  userId,
  assignmentId,
  input,
) => {
  const effectiveDate = input.effectiveDate;
  const newJobId = input.newJobId;
  const isPrimary = input.isPrimary ?? false;
  const description = hasOwn(input, "description")
    ? normalizeNullableText(input.description)
    : null;
  const proficiencyLevel = hasOwn(input, "proficiencyLevel")
    ? input.proficiencyLevel
    : null;

  try {
    const result = await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);
      await lockEmployeeJobProfile(tx, context.id);

      const current = await tx.employeeJobAssignment.findFirst({
        where: {
          id: assignmentId,
          companyId: context.companyId,
          employeeId: context.id,
        },
        select: {
          id: true,
          jobId: true,
          status: true,
          startDate: true,
          endDate: true,
          isPrimary: true,
        },
      });

      if (!current) {
        throw createError(
          "سابقه شغلی پیدا نشد",
          404,
          "JOB_ASSIGNMENT_NOT_FOUND",
        );
      }

      if (current.status !== "ACTIVE") {
        throw createError(
          "فقط سابقهٔ شغلی فعال را می‌توان با تغییر شغل خاتمه داد",
          409,
          "JOB_ASSIGNMENT_NOT_ACTIVE_FOR_CHANGE",
        );
      }

      if (newJobId === current.jobId) {
        throw createError(
          "شغل مقصد باید با شغل فعلی متفاوت باشد",
          409,
          "JOB_CHANGE_SAME_JOB",
        );
      }

      await ensureActiveJob(tx, context.companyId, newJobId);

      const previousEndDate = resolveJobChangeEndDate(
        current.startDate,
        effectiveDate,
      );

      await tx.employeeJobAssignment.update({
        where: { id: current.id },
        data: {
          status: "INACTIVE",
          endDate: parseDate(previousEndDate),
          isPrimary: false,
        },
      });

      const newStartDate = parseDate(effectiveDate);
      const newState = {
        startDate: newStartDate,
        endDate: null,
        status: "ACTIVE",
        isPrimary,
      };

      if (isPrimary) {
        await demoteOverlappingPrimaryAssignments(tx, context, newState);
      }

      const created = await tx.employeeJobAssignment.create({
        data: {
          companyId: context.companyId,
          employeeId: context.id,
          jobId: newJobId,
          isPrimary: newState.isPrimary,
          proficiencyLevel,
          startDate: newState.startDate,
          endDate: null,
          status: "ACTIVE",
          description,
        },
        select: { id: true },
      });

      return {
        previousAssignmentId: current.id,
        newAssignmentId: created.id,
      };
    });

    const profile = await getPersonJobProfile(fastify, userId);
    const newAssignment = profile.assignments.find(
      (item) => item.id === result.newAssignmentId,
    );
    const previousAssignment = profile.assignments.find(
      (item) => item.id === result.previousAssignmentId,
    );

    if (!newAssignment || !previousAssignment) {
      throw createError(
        "تغییر شغل ثبت شد اما در پروفایل قابل بازیابی نیست",
        500,
        "JOB_CHANGE_ASSIGNMENT_NOT_FOUND",
      );
    }

    return {
      previousAssignment,
      assignment: newAssignment,
    };
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const updatePersonJobProfile = async (
  fastify,
  userId,
  assignmentId,
  input,
) => {
  const performanceInput = hasOwn(input, "performance")
    ? input.performance
    : null;
  const competencyInput = hasOwn(input, "competencies")
    ? input.competencies
    : null;
  const performanceData =
    performanceInput && hasOwn(performanceInput, "performances")
      ? performanceInput.performances.map(validatePerformanceEntry)
      : null;

  try {
    await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);
      await lockEmployeeJobProfile(tx, context.id);

      const assignment = await tx.employeeJobAssignment.findFirst({
        where: {
          id: assignmentId,
          companyId: context.companyId,
          employeeId: context.id,
        },
        select: {
          id: true,
          jobId: true,
        },
      });

      if (!assignment) {
        throw createError(
          "سابقه شغلی پیدا نشد",
          404,
          "JOB_ASSIGNMENT_NOT_FOUND",
        );
      }

      if (performanceInput !== null) {
        const section = await ensureJobSection(
          tx,
          context,
          assignment,
          "PERFORMANCE",
        );

        if (hasOwn(performanceInput, "description")) {
          await tx.profileSection.update({
            where: {
              id: section.id,
            },
            data: {
              description: normalizeNullableText(performanceInput.description),
            },
          });
        }

        if (performanceData !== null) {
          const evidenceFileIds = [
            ...new Set(
              performanceData
                .map((item) => item.evidenceFileId)
                .filter(Boolean),
            ),
          ];

          if (evidenceFileIds.length > 0) {
            const files = await tx.file.findMany({
              where: {
                id: {
                  in: evidenceFileIds,
                },
                companyId: context.companyId,
              },
              select: {
                id: true,
              },
            });

            if (files.length !== evidenceFileIds.length) {
              throw createError(
                "یکی از فایل‌های شواهد پیدا نشد یا متعلق به شرکت شما نیست",
                400,
                "INVALID_JOB_PERFORMANCE_FILE",
              );
            }
          }

          await tx.profilePerformanceEntry.deleteMany({
            where: {
              sectionId: section.id,
              companyId: context.companyId,
              employeeId: context.id,
            },
          });

          if (performanceData.length > 0) {
            await tx.profilePerformanceEntry.createMany({
              data: performanceData.map((item) => ({
                ...item,
                sectionId: section.id,
                companyId: context.companyId,
                employeeId: context.id,
              })),
            });
          }
        }
      }

      if (competencyInput !== null) {
        const section = await ensureJobSection(
          tx,
          context,
          assignment,
          "COMPETENCY",
        );

        if (hasOwn(competencyInput, "description")) {
          await tx.profileSection.update({
            where: {
              id: section.id,
            },
            data: {
              description: normalizeNullableText(competencyInput.description),
            },
          });
        }

        if (hasOwn(competencyInput, "competencies")) {
          const competencyData = await validateJobCompetencies(
            tx,
            context,
            assignment.jobId,
            competencyInput.competencies,
          );

          await tx.profileCompetencyEntry.deleteMany({
            where: {
              sectionId: section.id,
              companyId: context.companyId,
              employeeId: context.id,
            },
          });

          if (competencyData.length > 0) {
            await tx.profileCompetencyEntry.createMany({
              data: competencyData.map((item) => ({
                ...item,
                sectionId: section.id,
              })),
            });
          }
        }
      }
    });

    const profile = await getPersonJobProfile(fastify, userId);
    const updatedAssignment = profile.assignments.find(
      (item) => item.id === assignmentId,
    );

    if (!updatedAssignment) {
      throw createError(
        "سابقه شغلی پس از ویرایش در پروفایل پیدا نشد",
        404,
        "JOB_ASSIGNMENT_NOT_FOUND",
      );
    }

    return updatedAssignment;
  } catch (error) {
    handleDatabaseError(error);
  }
};
