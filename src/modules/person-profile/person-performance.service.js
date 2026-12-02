import { createError } from "../../errors/error.js";
import { formatDate, parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText } from "../../utils/text.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";

const ensureProfileAndPerformanceSection = async (tx, context) => {
  const profile = await tx.employeeProfile.upsert({
    where: { employeeId: context.id },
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
      kind: "PERFORMANCE",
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
        kind: "PERFORMANCE",
        jobAssignmentId: null,
        positionAssignmentId: null,
        description: null,
      },
    });
  }

  return section;
};

const validatePerformance = (item) => {
  const periodStart = parseDate(item.periodStart);
  const periodEnd = parseDate(item.periodEnd);

  if (periodStart && periodEnd && periodEnd < periodStart) {
    throw createError(
      "تاریخ پایان دوره عملکرد نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_PERFORMANCE_PERIOD",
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
      "INVALID_SELF_SCORE",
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
  };
};

export const getPersonPerformanceProfile = async (fastify, userId) => {
  const context = await getAuthenticatedEmployee(fastify.prisma, userId);

  const section = await fastify.prisma.profileSection.findFirst({
    where: {
      companyId: context.companyId,
      employeeId: context.id,
      subject: "PERSON",
      kind: "PERFORMANCE",
      jobAssignmentId: null,
      positionAssignmentId: null,
    },
    select: {
      description: true,
      performanceEntries: {
        orderBy: [{ periodStart: "asc" }, { id: "asc" }],
        select: {
          id: true,
          title: true,
          description: true,
          expectedResult: true,
          actualResult: true,
          selfScore: true,
          periodStart: true,
          periodEnd: true,
          evidenceFileId: true,
        },
      },
    },
  });

  return {
    description: section?.description ?? null,
    performances: (section?.performanceEntries ?? []).map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      expectedResult: item.expectedResult,
      actualResult: item.actualResult,
      selfScore: item.selfScore == null ? null : Number(item.selfScore),
      periodStart: formatDate(item.periodStart),
      periodEnd: formatDate(item.periodEnd),
      evidenceFileId: item.evidenceFileId,
    })),
  };
};

export const updatePersonPerformanceProfile = async (
  fastify,
  userId,
  input,
) => {
  const performanceData = hasOwn(input, "performances")
    ? input.performances.map(validatePerformance)
    : null;

  await fastify.prisma.$transaction(async (tx) => {
    const context = await getAuthenticatedEmployee(tx, userId);
    const section = await ensureProfileAndPerformanceSection(tx, context);

    if (hasOwn(input, "description")) {
      await tx.profileSection.update({
        where: { id: section.id },
        data: {
          description: normalizeNullableText(input.description),
        },
      });
    }

    if (performanceData !== null) {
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
  });

  return getPersonPerformanceProfile(fastify, userId);
};
