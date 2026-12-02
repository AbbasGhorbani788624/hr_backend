import { createError } from "../../errors/error.js";
import { formatDate, parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText } from "../../utils/text.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";

const todayUtc = () => {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
};

const formatTimestamp = (value) =>
  value instanceof Date ? value.toISOString() : value;

const validateAssignmentDateRange = (startDate, endDate) => {
  if (endDate && endDate < startDate) {
    throw createError(
      "تاریخ پایان تصدی نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_POSITION_ASSIGNMENT_DATES",
    );
  }
};

const normalizeAssignmentState = (input, current) => {
  const startDate = hasOwn(input, "startDate")
    ? parseDate(input.startDate)
    : current.startDate;
  let endDate = hasOwn(input, "endDate")
    ? parseDate(input.endDate)
    : (current.endDate ?? null);
  const status = input.status ?? current.status;
  let isPrimary = input.isPrimary ?? current.isPrimary;

  if (
    status === "ENDED" &&
    current.status !== "ENDED" &&
    !hasOwn(input, "endDate") &&
    !endDate
  ) {
    endDate = todayUtc();
  }

  if (
    status === "ACTIVE" &&
    current.status === "ENDED" &&
    !hasOwn(input, "endDate")
  ) {
    endDate = null;
  }

  if (status === "ENDED" && !endDate) {
    throw createError(
      "برای انتساب خاتمه‌یافته، تاریخ پایان الزامی است",
      400,
      "POSITION_ASSIGNMENT_END_DATE_REQUIRED",
    );
  }

  if (status !== "ACTIVE") {
    if (input.isPrimary === true) {
      throw createError(
        "فقط انتساب فعال می‌تواند پست اصلی باشد",
        409,
        "INACTIVE_POSITION_CANNOT_BE_PRIMARY",
      );
    }

    isPrimary = false;
  }

  validateAssignmentDateRange(startDate, endDate);

  return { startDate, endDate, status, isPrimary };
};

const positionCompetencySelect = {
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

const positionSelect = {
  id: true,
  positionCode: true,
  title: true,
  description: true,
  status: true,
  positionType: true,
  managementLevel: true,
  department: {
    select: {
      id: true,
      name: true,
    },
  },
  competencies: {
    where: {
      competency: {
        status: "ACTIVE",
      },
    },
    select: positionCompetencySelect,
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

const handleDatabaseError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "این انتساب یا بخش پروفایل قبلاً ثبت شده است",
      409,
      "DUPLICATE_POSITION_PROFILE_DATA",
    );
  }

  if (error?.code === "P2003") {
    throw createError(
      "پست، فایل یا شایستگی انتخاب‌شده معتبر نیست",
      400,
      "INVALID_POSITION_PROFILE_REFERENCE",
    );
  }

  if (error?.code === "P2004") {
    const databaseError = String(error.meta?.database_error ?? "");

    if (
      databaseError.includes("concurrent primary assignment") ||
      databaseError.includes("position capacity")
    ) {
      throw createError(
        "ظرفیت پست تکمیل شده است",
        409,
        "POSITION_CAPACITY_CONFLICT",
      );
    }

    if (
      databaseError.includes("employee_position_assignments_no_overlapping")
    ) {
      throw createError(
        "بازه این انتساب با انتساب دیگری از همین پست یا پست اصلی هم‌پوشانی دارد",
        409,
        "POSITION_ASSIGNMENT_CONFLICT",
      );
    }

    throw createError(
      "انتساب با یکی از محدودیت‌های پست سازگار نیست",
      409,
      "POSITION_ASSIGNMENT_CONFLICT",
    );
  }

  if (error?.code === "P2025") {
    throw createError(
      "انتساب یا بخش پروفایل پیدا نشد",
      404,
      "POSITION_PROFILE_NOT_FOUND",
    );
  }

  if (error?.code === "P2034") {
    throw createError(
      "تداخل در عملیات هم‌زمان رخ داده است. دوباره تلاش کنید",
      409,
      "POSITION_PROFILE_TRANSACTION_CONFLICT",
    );
  }

  throw error;
};

const validatePerformanceEntry = (item) => {
  const periodStart = parseDate(item.periodStart);
  const periodEnd = parseDate(item.periodEnd);

  if (periodStart && periodEnd && periodEnd < periodStart) {
    throw createError(
      "تاریخ پایان عملکرد نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_POSITION_PERFORMANCE_PERIOD",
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
      "INVALID_POSITION_PERFORMANCE_SCORE",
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

const validatePositionCompetencies = async (
  tx,
  context,
  positionId,
  items,
) => {
  const competencyIds = [...new Set(items.map((item) => item.competencyId))];

  if (competencyIds.length !== items.length) {
    throw createError(
      "هر شایستگی برای این انتساب فقط یک‌بار می‌تواند ثبت شود",
      409,
      "DUPLICATE_POSITION_COMPETENCY",
    );
  }

  const allowedCompetencies = await tx.positionCompetency.findMany({
    where: {
      companyId: context.companyId,
      positionId,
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

  for (const item of items) {
    if (!allowedIds.has(item.competencyId)) {
      throw createError(
        "شایستگی انتخاب‌شده برای این پست تعریف نشده یا فعال نیست",
        400,
        "INVALID_POSITION_COMPETENCY",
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
        "سطح خوداظهاری متعلق به شایستگی انتخاب‌شده نیست",
        400,
        "INVALID_POSITION_COMPETENCY_LEVEL",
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

const ensurePositionSection = async (tx, context, assignment, kind) => {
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
      subject: "POSITION",
      kind,
      jobAssignmentId: null,
      positionAssignmentId: assignment.id,
    },
  });

  if (!section) {
    section = await tx.profileSection.create({
      data: {
        profileId: profile.id,
        companyId: context.companyId,
        employeeId: context.id,
        subject: "POSITION",
        kind,
        jobAssignmentId: null,
        positionAssignmentId: assignment.id,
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
  await tx.employeePositionAssignment.updateMany({
    where: {
      companyId: context.companyId,
      employeeId: context.id,
      isPrimary: true,
      status: {
        in: ["ACTIVE", "ENDED"],
      },
      deletedAt: null,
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

const lockEmployeePositionProfile = async (tx, employeeId) => {
  await tx.$queryRaw`
    SELECT id
    FROM employees
    WHERE id = ${employeeId}::uuid
    FOR UPDATE
  `;
};

const mapPositionCompetency = (item) => ({
  competencyId: item.competencyId,
  name: item.competency.name,
  description: item.competency.description,
  competencyType: item.competency.competencyType,
  requiredLevelId: item.requiredLevelId,
  requiredLevel: item.requiredLevel,
  importance: item.importance,
  weight: item.weight == null ? null : Number(item.weight),
  descriptionForPosition: item.description,
  levels: item.competency.levels,
});

const mapPosition = (position) => ({
  id: position.id,
  positionCode: position.positionCode,
  title: position.title,
  description: position.description,
  status: position.status,
  positionType: position.positionType,
  managementLevel: position.managementLevel,
  department: position.department,
  competencies: position.competencies.map(mapPositionCompetency),
});

const asObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};

const mapAssignmentHistory = (item) => {
  const oldValues = asObject(item.oldValues);
  const newValues = asObject(item.newValues);
  const actor = item.user;

  return {
    id: item.id,
    action: item.action,
    previousPosition: oldValues.positionId
      ? {
          id: oldValues.positionId,
          positionCode: oldValues.positionCode ?? null,
          title: oldValues.positionTitle ?? null,
        }
      : null,
    newPosition: newValues.positionId
      ? {
          id: newValues.positionId,
          positionCode: newValues.positionCode ?? null,
          title: newValues.positionTitle ?? null,
        }
      : null,
    reason: newValues.reason ?? null,
    actor: actor
      ? {
          id: actor.id,
          username: actor.username,
          displayName:
            [actor.person?.firstName, actor.person?.lastName]
              .filter(Boolean)
              .join(" ") || actor.username,
        }
      : {
          id: item.userId,
          username: null,
          displayName: "کاربر نامشخص",
        },
    createdAt: formatTimestamp(item.createdAt),
  };
};

export const getPersonPositionProfile = async (fastify, userId) => {
  const context = await getAuthenticatedEmployee(fastify.prisma, userId);

  const [availablePositions, assignments] = await Promise.all([
    fastify.prisma.position.findMany({
      where: {
        companyId: context.companyId,
        status: "ACTIVE",
      },
      orderBy: [{ title: "asc" }, { positionCode: "asc" }, { id: "asc" }],
      select: positionSelect,
    }),

    fastify.prisma.employeePositionAssignment.findMany({
      where: {
        companyId: context.companyId,
        employeeId: context.id,
      },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        positionId: true,
        assignmentType: true,
        isPrimary: true,
        startDate: true,
        endDate: true,
        allocationPercentage: true,
        status: true,
        cancellationReason: true,
        cancelledAt: true,
        cancelledById: true,
        deletionReason: true,
        deletedAt: true,
        deletedById: true,
        position: {
          select: positionSelect,
        },
        profileSections: {
          where: {
            subject: "POSITION",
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
      },
    }),
  ]);

  const historyItems =
    assignments.length > 0
      ? await fastify.prisma.auditLog.findMany({
          where: {
            companyId: context.companyId,
            entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
            entityId: {
              in: assignments.map((assignment) => assignment.id),
            },
            action: {
              in: [
                "POSITION_ASSIGNMENT_CORRECTED",
                "POSITION_ASSIGNMENT_CANCELLED",
                "POSITION_ASSIGNMENT_DELETED",
              ],
            },
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            entityId: true,
            userId: true,
            action: true,
            oldValues: true,
            newValues: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                username: true,
                person: {
                  select: {
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        })
      : [];
  const historyByAssignmentId = new Map();
  for (const item of historyItems) {
    const history = historyByAssignmentId.get(item.entityId) ?? [];
    history.push(mapAssignmentHistory(item));
    historyByAssignmentId.set(item.entityId, history);
  }

  const mapAssignment = (assignment) => {
    const performanceSection = assignment.profileSections.find(
      (section) => section.kind === "PERFORMANCE",
    );
    const competencySection = assignment.profileSections.find(
      (section) => section.kind === "COMPETENCY",
    );

    return {
      id: assignment.id,
      positionId: assignment.positionId,
      assignmentType: assignment.assignmentType,
      isPrimary: assignment.isPrimary,
      startDate: formatDate(assignment.startDate),
      endDate: formatDate(assignment.endDate),
      allocationPercentage:
        assignment.allocationPercentage == null
          ? null
          : Number(assignment.allocationPercentage),
      status: assignment.status,
      cancellationReason: assignment.cancellationReason,
      cancelledAt: formatTimestamp(assignment.cancelledAt),
      cancelledById: assignment.cancelledById,
      deletionReason: assignment.deletionReason,
      deletedAt: formatTimestamp(assignment.deletedAt),
      deletedById: assignment.deletedById,
      history: historyByAssignmentId.get(assignment.id) ?? [],
      position: mapPosition(assignment.position),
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

  return {
    availablePositions: availablePositions.map(mapPosition),
    assignments: assignments
      .filter((assignment) => !assignment.deletedAt)
      .map(mapAssignment),
    deletedAssignments: assignments
      .filter((assignment) => assignment.deletedAt)
      .map(mapAssignment),
  };
};

export const createPersonPositionAssignment = async (
  fastify,
  userId,
  input,
) => {
  const startDate = parseDate(input.startDate);
  const endDate = parseDate(input.endDate);

  validateAssignmentDateRange(startDate, endDate);

  try {
    const assignment = await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);
      await lockEmployeePositionProfile(tx, context.id);

      const positions = await tx.$queryRaw`
        SELECT id
        FROM positions
        WHERE id = ${input.positionId}::uuid
          AND company_id = ${context.companyId}::uuid
          AND status = 'ACTIVE'::"ActiveStatus"
        FOR UPDATE
      `;
      const position = positions[0];

      if (!position) {
        throw createError(
          "پست انتخاب‌شده پیدا نشد یا فعال نیست",
          400,
          "INVALID_POSITION",
        );
      }

      if (input.isPrimary === true) {
        await demoteOverlappingPrimaryAssignments(tx, context, {
          startDate,
          endDate,
        });
      }

      return tx.employeePositionAssignment.create({
        data: {
          companyId: context.companyId,
          employeeId: context.id,
          positionId: position.id,
          assignmentType: input.assignmentType,
          isPrimary: input.isPrimary ?? false,
          startDate,
          endDate,
          allocationPercentage: input.allocationPercentage ?? null,
        },
        select: {
          id: true,
        },
      });
    });

    const profile = await getPersonPositionProfile(fastify, userId);
    const createdAssignment = profile.assignments.find(
      (item) => item.id === assignment.id,
    );

    if (!createdAssignment) {
      throw createError(
        "انتساب ساخته شد اما در پروفایل قابل بازیابی نیست",
        500,
        "CREATED_POSITION_ASSIGNMENT_NOT_FOUND",
      );
    }

    return createdAssignment;
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const updatePersonPositionAssignment = async (
  fastify,
  userId,
  assignmentId,
  input,
) => {
  try {
    await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);
      await lockEmployeePositionProfile(tx, context.id);

      const current = await tx.employeePositionAssignment.findFirst({
        where: {
          id: assignmentId,
          companyId: context.companyId,
          employeeId: context.id,
        },
        select: {
          id: true,
          assignmentType: true,
          isPrimary: true,
          startDate: true,
          endDate: true,
          allocationPercentage: true,
          status: true,
          deletedAt: true,
        },
      });

      if (!current) {
        throw createError(
          "انتساب پست پیدا نشد",
          404,
          "POSITION_ASSIGNMENT_NOT_FOUND",
        );
      }

      if (current.deletedAt) {
        throw createError(
          "انتساب حذف‌شده قابل ویرایش یا فعال‌سازی مجدد نیست",
          409,
          "DELETED_POSITION_ASSIGNMENT_IMMUTABLE",
        );
      }

      if (current.status === "CANCELLED") {
        throw createError(
          "انتساب لغوشده قابل ویرایش یا فعال‌سازی مجدد نیست",
          409,
          "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
        );
      }

      if (current.status === "ENDED") {
        throw createError(
          "انتساب خاتمه‌یافته فقط‌خواندنی است و دوباره قابل ویرایش یا فعال‌سازی نیست",
          409,
          "ENDED_POSITION_ASSIGNMENT_IMMUTABLE",
        );
      }

      const state = normalizeAssignmentState(input, current);
      if (state.isPrimary) {
        await demoteOverlappingPrimaryAssignments(
          tx,
          context,
          state,
          current.id,
        );
      }

      await tx.employeePositionAssignment.update({
        where: {
          id: current.id,
        },
        data: {
          assignmentType: input.assignmentType ?? current.assignmentType,
          ...state,
          allocationPercentage: hasOwn(input, "allocationPercentage")
            ? input.allocationPercentage
            : current.allocationPercentage,
        },
      });
    });

    const profile = await getPersonPositionProfile(fastify, userId);
    const updatedAssignment = profile.assignments.find(
      (item) => item.id === assignmentId,
    );

    if (!updatedAssignment) {
      throw createError(
        "انتساب پس از ویرایش در پروفایل پیدا نشد",
        404,
        "POSITION_ASSIGNMENT_NOT_FOUND",
      );
    }

    return updatedAssignment;
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const updatePersonPositionProfile = async (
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
      await lockEmployeePositionProfile(tx, context.id);

      const assignment = await tx.employeePositionAssignment.findFirst({
        where: {
          id: assignmentId,
          companyId: context.companyId,
          employeeId: context.id,
        },
        select: {
          id: true,
          positionId: true,
          isPrimary: true,
          status: true,
          startDate: true,
          endDate: true,
          deletedAt: true,
        },
      });

      if (!assignment) {
        throw createError(
          "انتساب پست پیدا نشد",
          404,
          "POSITION_ASSIGNMENT_NOT_FOUND",
        );
      }

      if (assignment.deletedAt) {
        throw createError(
          "اطلاعات انتساب حذف‌شده قابل ویرایش نیست",
          409,
          "DELETED_POSITION_ASSIGNMENT_IMMUTABLE",
        );
      }

      if (assignment.status === "CANCELLED") {
        throw createError(
          "اطلاعات انتساب لغوشده قابل ویرایش نیست",
          409,
          "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
        );
      }

      if (assignment.status === "ENDED") {
        throw createError(
          "اطلاعات انتساب خاتمه‌یافته قابل ویرایش نیست",
          409,
          "ENDED_POSITION_ASSIGNMENT_IMMUTABLE",
        );
      }

      if (hasOwn(input, "isPrimary")) {
        if (input.isPrimary && assignment.status !== "ACTIVE") {
          throw createError(
            "فقط انتساب فعال می‌تواند پست اصلی باشد",
            409,
            "INACTIVE_POSITION_CANNOT_BE_PRIMARY",
          );
        }

        if (input.isPrimary) {
          await demoteOverlappingPrimaryAssignments(
            tx,
            context,
            {
              startDate: assignment.startDate,
              endDate: assignment.endDate,
            },
            assignment.id,
          );
        }

        await tx.employeePositionAssignment.update({
          where: {
            id: assignment.id,
          },
          data: {
            isPrimary: input.isPrimary,
          },
        });
      }

      if (performanceInput !== null) {
        const section = await ensurePositionSection(
          tx,
          context,
          assignment,
          "PERFORMANCE",
        );

        const performanceDescription = hasOwn(
          performanceInput,
          "description",
        );

        if (performanceDescription) {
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
                "INVALID_POSITION_PERFORMANCE_FILE",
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
        const section = await ensurePositionSection(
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
          const competencyData = await validatePositionCompetencies(
            tx,
            context,
            assignment.positionId,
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

    const profile = await getPersonPositionProfile(fastify, userId);
    const updatedAssignment = profile.assignments.find(
      (item) => item.id === assignmentId,
    );

    if (!updatedAssignment) {
      throw createError(
        "انتساب پس از ویرایش در پروفایل پیدا نشد",
        404,
        "POSITION_ASSIGNMENT_NOT_FOUND",
      );
    }

    return updatedAssignment;
  } catch (error) {
    handleDatabaseError(error);
  }
};
