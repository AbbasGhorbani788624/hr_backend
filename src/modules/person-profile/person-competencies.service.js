import { createError } from "../../errors/error.js";
import { formatDate, parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText } from "../../utils/text.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";
import { resolveEmployeeProfile } from "../profile-resolution/profile-resolution.service.js";

const handlePrismaError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "اطلاعات تکراری است و امکان ثبت آن وجود ندارد",
      409,
      "DUPLICATE_PROFILE_DATA",
    );
  }

  if (error?.code === "P2003") {
    throw createError(
      "یکی از اطلاعات انتخاب‌شده معتبر نیست یا وابستگی آن وجود ندارد",
      400,
      "INVALID_PROFILE_REFERENCE",
    );
  }

  if (error?.code === "P2025") {
    throw createError(
      "رکورد موردنظر پیدا نشد",
      404,
      "PROFILE_RECORD_NOT_FOUND",
    );
  }

  if (error?.code === "P2034") {
    throw createError(
      "تداخل در عملیات هم‌زمان رخ داده است. دوباره تلاش کنید",
      409,
      "PROFILE_TRANSACTION_CONFLICT",
    );
  }

  throw error;
};

const ensurePersonProfileAndSection = async (tx, context, kind) => {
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
      subject: "PERSON",
      kind,
      jobAssignmentId: null,
      positionAssignmentId: null,
    },
  });

  if (!section) {
    section = await tx.profileSection.create({
      data: {
        profileId: profile.id,
        companyId: context.companyId,
        employeeId: context.id,
        subject: "PERSON",
        kind,
        jobAssignmentId: null,
        positionAssignmentId: null,
      },
    });
  }

  return { profile, section };
};

const validateEducation = (item) => {
  const startDate = parseDate(item.startDate);
  const endDate = parseDate(item.endDate);

  if (startDate && endDate && endDate < startDate) {
    throw createError(
      "تاریخ پایان تحصیل نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_EDUCATION_DATE",
    );
  }

  return {
    degree: item.degree,
    fieldOfStudy: normalizeNullableText(item.fieldOfStudy),
    institution: normalizeNullableText(item.institution),
    country: normalizeNullableText(item.country),
    startDate,
    endDate,
    grade: normalizeNullableText(item.grade),
    description: normalizeNullableText(item.description),
  };
};

const validateExperience = (item) => {
  const startDate = parseDate(item.startDate);
  const endDate = parseDate(item.endDate);
  const isCurrent = item.isCurrent === true;

  if (item.experienceType === "EMPLOYMENT" && !normalizeNullableText(item.companyName)) {
    throw createError(
      "نام شرکت برای سابقه استخدام الزامی است",
      400,
      "EXPERIENCE_COMPANY_REQUIRED",
    );
  }

  if (isCurrent && endDate) {
    throw createError(
      "سابقه جاری نباید تاریخ پایان داشته باشد",
      400,
      "INVALID_CURRENT_EXPERIENCE",
    );
  }

  if (!isCurrent && startDate && endDate && endDate < startDate) {
    throw createError(
      "تاریخ پایان سابقه کاری نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_EXPERIENCE_DATE",
    );
  }

  return {
    experienceType: item.experienceType,
    companyName: normalizeNullableText(item.companyName),
    jobTitle: item.jobTitle.trim(),
    startDate,
    endDate: isCurrent ? null : endDate,
    responsibilities: normalizeNullableText(item.responsibilities),
    achievements: normalizeNullableText(item.achievements),
    isCurrent,
  };
};

const validateTraining = (item) => ({
  title: item.title.trim(),
  level: normalizeNullableText(item.level),
  duration: item.duration ?? null,
  certificateType: item.certificateType ?? "NONE",
  date: parseDate(item.date),
});

const validateCompetencies = async (
  tx,
  context,
  section,
  items,
  { actorUserId },
) => {
  const competencyIds = [...new Set(items.map((item) => item.competencyId))];

  if (items.length !== competencyIds.length) {
    throw createError(
      "هر شایستگی فقط یک بار در درخواست می‌تواند انتخاب شود",
      409,
      "DUPLICATE_COMPETENCY",
    );
  }

  const activeCompetencies = await tx.competency.findMany({
    where: {
      companyId: context.companyId,
      status: "ACTIVE",
      id: {
        in: competencyIds,
      },
    },
    select: {
      id: true,
    },
  });

  const allowedIds = new Set(
    activeCompetencies.map((item) => item.id),
  );

  for (const item of items) {
    if (!allowedIds.has(item.competencyId)) {
      throw createError(
        "شایستگی انتخاب‌شده متعلق به شرکت یا فهرست قابل انتخاب کاربر نیست",
        400,
        "INVALID_COMPETENCY",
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

  const levelById = new Map(
    levels.map((level) => [level.id, level.competencyId]),
  );

  for (const item of items) {
    if (levelById.get(item.selfLevelId) !== item.competencyId) {
      throw createError(
        "سطح خودارزیابی متعلق به شایستگی انتخاب‌شده نیست",
        400,
        "INVALID_SELF_LEVEL",
      );
    }
  }

  if (actorUserId) {
    const resolved = await resolveEmployeeProfile(tx, {
      companyId: context.companyId,
      employeeId: context.id,
      actorUserId,
      asOfDate: new Date(),
    });
    const effectiveIds = new Set(
      (resolved.competencies ?? []).map(
        (row) => row.data?.competencyId ?? row.competencyId,
      ),
    );
    const supplementary = items.filter(
      (item) => !effectiveIds.has(item.competencyId),
    );
    if (supplementary.length > 15) {
      throw createError(
        "حداکثر ۱۵ شایستگی تکمیلی می‌توانید ثبت کنید",
        400,
        "SUPPLEMENTARY_COMPETENCY_LIMIT",
      );
    }
  }

  return items.map((item) => ({
    companyId: context.companyId,
    employeeId: context.id,
    sectionId: section.id,
    competencyId: item.competencyId,
    selfLevelId: item.selfLevelId,
    evidence: normalizeNullableText(item.evidence),
    source: "SELF_DECLARED",
  }));
};

export const getPersonCompetenciesProfile = async (fastify, userId) => {
  const context = await getAuthenticatedEmployee(fastify.prisma, userId);

  const [
    educations,
    experiences,
    trainings,
    available,
    companyCompetencies,
    sectionData,
  ] = await Promise.all([
    fastify.prisma.employeeEducation.findMany({
      where: {
        employeeId: context.id,
      },
      orderBy: [{ startDate: "asc" }, { id: "asc" }],
    }),

    fastify.prisma.employeeExperience.findMany({
      where: {
        employeeId: context.id,
      },
      orderBy: [{ startDate: "asc" }, { id: "asc" }],
    }),

    fastify.prisma.employeeTraining.findMany({
      where: {
        employeeId: context.id,
      },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    }),

    fastify.prisma.competency.findMany({
      where: {
        companyId: context.companyId,
        status: "ACTIVE",
      },
      select: {
        id: true,
        name: true,
        description: true,
        competencyType: true,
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
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),

    fastify.prisma.companyCompetency.findMany({
      where: {
        companyId: context.companyId,
      },
      select: {
        competencyId: true,
        expectedLevelId: true,
        expectedLevel: {
          select: {
            level: true,
            title: true,
          },
        },
      },
    }),

    fastify.prisma.profileSection.findFirst({
      where: {
        companyId: context.companyId,
        employeeId: context.id,
        subject: "PERSON",
        kind: "COMPETENCY",
        jobAssignmentId: null,
        positionAssignmentId: null,
      },
      select: {
        description: true,
        competencyEntries: {
          select: {
            id: true,
            competencyId: true,
            evidence: true,
            source: true,

            competency: {
              select: {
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
          },
        },
      },
    }),
  ]);

  const companyCompetencyById = new Map(
    companyCompetencies.map((item) => [item.competencyId, item]),
  );

  const competencies = (sectionData?.competencyEntries ?? []).map((entry) => ({
    id: entry.id,
    competencyId: entry.competencyId,
    competencyName: entry.competency.name,
    competencyDescription: entry.competency.description,
    competencyType: entry.competency.competencyType,
    selfLevelId: entry.selfLevel.id,
    selfLevel: entry.selfLevel.level,
    selfLevelTitle: entry.selfLevel.title,
    selfLevelDescription: entry.selfLevel.description,
    evidence: entry.evidence,
    source: entry.source,
  }));

  return {
    competencyDescription: sectionData?.description ?? null,
    educations: educations.map((item) => ({
      id: item.id,
      degree: item.degree,
      fieldOfStudy: item.fieldOfStudy,
      institution: item.institution,
      country: item.country,
      startDate: formatDate(item.startDate),
      endDate: formatDate(item.endDate),
      grade: item.grade,
      description: item.description,
    })),

    experiences: experiences.map((item) => ({
      id: item.id,
      experienceType: item.experienceType,
      companyName: item.companyName,
      jobTitle: item.jobTitle,
      startDate: formatDate(item.startDate),
      endDate: formatDate(item.endDate),
      responsibilities: item.responsibilities,
      achievements: item.achievements,
      isCurrent: item.isCurrent,
    })),

    trainings: trainings.map((item) => ({
      id: item.id,
      title: item.title,
      level: item.level,
      duration: item.duration,
      certificateType: item.certificateType,
      date: formatDate(item.date),
    })),

    competencies,

    availableCompetencies: available.map((item) => {
      const expected = companyCompetencyById.get(item.id);

      return {
        competencyId: item.id,
        name: item.name,
        description: item.description,
        competencyType: item.competencyType,
        expectedLevelId: expected?.expectedLevelId ?? null,
        expectedLevel: expected?.expectedLevel.level ?? null,
        expectedLevelTitle: expected?.expectedLevel.title ?? null,

        levels: item.levels.map((level) => ({
          id: level.id,
          level: level.level,
          title: level.title,
          description: level.description,
          behavioralIndicators: level.behavioralIndicators,
        })),
      };
    }),
  };
};

export const updatePersonCompetenciesProfile = async (
  fastify,
  userId,
  input,
) => {
  try {
    await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);

      const educationData = hasOwn(input, "educations")
        ? input.educations.map(validateEducation)
        : null;

      const experienceData = hasOwn(input, "experiences")
        ? input.experiences.map(validateExperience)
        : null;

      const trainingData = hasOwn(input, "trainings")
        ? input.trainings.map(validateTraining)
        : null;

      let competencySectionId = null;
      let competencyData = null;
      let competencySection = null;

      if (
        hasOwn(input, "competencies") ||
        hasOwn(input, "competencyDescription")
      ) {
        const { section } = await ensurePersonProfileAndSection(
          tx,
          context,
          "COMPETENCY",
        );

        competencySection = section;
        competencySectionId = section.id;

        if (hasOwn(input, "competencies")) {
          competencyData = await validateCompetencies(
            tx,
            context,
            section,
            input.competencies,
            { actorUserId: userId },
          );
        }
      }

      if (educationData !== null) {
        await tx.employeeEducation.deleteMany({
          where: {
            employeeId: context.id,
          },
        });

        if (educationData.length > 0) {
          await tx.employeeEducation.createMany({
            data: educationData.map((item) => ({
              employeeId: context.id,
              ...item,
            })),
          });
        }
      }

      if (experienceData !== null) {
        await tx.employeeExperience.deleteMany({
          where: {
            employeeId: context.id,
          },
        });

        if (experienceData.length > 0) {
          await tx.employeeExperience.createMany({
            data: experienceData.map((item) => ({
              employeeId: context.id,
              ...item,
            })),
          });
        }
      }

      if (trainingData !== null) {
        await tx.employeeTraining.deleteMany({
          where: {
            employeeId: context.id,
          },
        });

        if (trainingData.length > 0) {
          await tx.employeeTraining.createMany({
            data: trainingData.map((item) => ({
              employeeId: context.id,
              ...item,
            })),
          });
        }
      }

      if (competencyData !== null) {
        await tx.profileCompetencyEntry.deleteMany({
          where: {
            sectionId: competencySectionId,
            companyId: context.companyId,
            employeeId: context.id,
          },
        });

        if (competencyData.length > 0) {
          await tx.profileCompetencyEntry.createMany({
            data: competencyData,
          });
        }
      }

      if (hasOwn(input, "competencyDescription")) {
        await tx.profileSection.update({
          where: { id: competencySection.id },
          data: {
            description: normalizeNullableText(input.competencyDescription),
          },
        });
      }
    });

    return await getPersonCompetenciesProfile(fastify, userId);
  } catch (error) {
    handlePrismaError(error);
  }
};
