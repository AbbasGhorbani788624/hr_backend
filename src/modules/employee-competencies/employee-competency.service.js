import { createError } from "../../errors/error.js";
import {
  assertEmployeeCompetencyActor,
  EMPLOYEE_COMPETENCY_ACTIONS,
} from "./employee-competency.authorization.js";

const competencySelect = {
  id: true,
  companyId: true,
  employeeId: true,
  competencyId: true,
  currentLevelId: true,
  assessmentDate: true,
  assessedByEmployeeId: true,
  evidence: true,
  source: true,
  status: true,
  competency: {
    select: { id: true, name: true, code: true },
  },
  currentLevel: {
    select: { id: true, levelNumber: true, title: true },
  },
};

const getActorEmployeeId = async (tx, userId, companyId) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      person: { select: { employee: { select: { id: true, companyId: true } } } },
    },
  });
  const employee = user?.person?.employee ?? null;
  if (!employee || employee.companyId !== companyId) {
    return null;
  }
  return employee.id;
};

const assertLevelForCompetency = async (tx, companyId, competencyId, levelId) => {
  const level = await tx.competencyLevel.findFirst({
    where: {
      id: levelId,
      competencyId,
      competency: { companyId },
    },
    select: { id: true },
  });
  if (!level) {
    throw createError(
      "سطح شایستگی برای این شرکت معتبر نیست",
      400,
      "INVALID_COMPETENCY_LEVEL",
    );
  }
};

export const listEmployeeCompetencies = async (
  prisma,
  { userId, companyId, status, employeeId, page = 1, limit = 50 },
) => {
  await assertEmployeeCompetencyActor(prisma, {
    userId,
    companyId,
    action: EMPLOYEE_COMPETENCY_ACTIONS.READ,
  });

  const where = {
    companyId,
    ...(status ? { status } : {}),
    ...(employeeId ? { employeeId } : {}),
  };

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    prisma.employeeCompetency.findMany({
      where,
      select: competencySelect,
      orderBy: [{ status: "asc" }, { assessmentDate: "desc" }],
      skip,
      take: limit,
    }),
    prisma.employeeCompetency.count({ where }),
  ]);

  return {
    data: items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const upsertEmployeeCompetencyAssessment = async (
  prisma,
  {
    userId,
    companyId,
    employeeId,
    competencyId,
    currentLevelId,
    source = "ASSESSMENT",
    evidence = null,
  },
) => {
  return prisma.$transaction(async (tx) => {
    await assertEmployeeCompetencyActor(tx, {
      userId,
      companyId,
      action: EMPLOYEE_COMPETENCY_ACTIONS.ASSESS,
    });

    const employee = await tx.employee.findFirst({
      where: { id: employeeId, companyId },
      select: { id: true },
    });
    if (!employee) {
      throw createError("کارمند پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
    }

    await assertLevelForCompetency(tx, companyId, competencyId, currentLevelId);

    const assessorEmployeeId = await getActorEmployeeId(tx, userId, companyId);

    const existing = await tx.employeeCompetency.findFirst({
      where: { employeeId, competencyId },
      select: { id: true, currentLevelId: true, competencyId: true, status: true },
    });

    const assessmentDate = new Date();

    if (!existing) {
      const created = await tx.employeeCompetency.create({
        data: {
          companyId,
          employeeId,
          competencyId,
          currentLevelId,
          assessmentDate,
          assessedByEmployeeId: assessorEmployeeId,
          evidence,
          source,
          status: "PENDING",
        },
        select: competencySelect,
      });

      await tx.employeeCompetencyHistory.create({
        data: {
          employeeCompetencyId: created.id,
          competencyId,
          previousLevelId: null,
          newLevelId: currentLevelId,
          changedById: userId,
          changeReason: "INITIAL_ASSESSMENT",
        },
      });

      return created;
    }

    if (existing.status === "APPROVED") {
      throw createError(
        "شایستگی تأییدشده قابل بازنویسی مستقیم نیست",
        409,
        "APPROVED_EMPLOYEE_COMPETENCY_IMMUTABLE",
      );
    }

    const previousLevelId = existing.currentLevelId;

    const updated = await tx.employeeCompetency.update({
      where: { id: existing.id },
      data: {
        currentLevelId,
        assessmentDate,
        assessedByEmployeeId: assessorEmployeeId,
        evidence,
        source,
        status: "PENDING",
      },
      select: competencySelect,
    });

    if (previousLevelId !== currentLevelId) {
      await tx.employeeCompetencyHistory.create({
        data: {
          employeeCompetencyId: existing.id,
          competencyId,
          previousLevelId,
          newLevelId: currentLevelId,
          changedById: userId,
          changeReason: "REASSESSMENT",
        },
      });
    }

    return updated;
  });
};

export const approveEmployeeCompetency = async (
  prisma,
  { userId, companyId, employeeCompetencyId },
) => {
  return prisma.$transaction(async (tx) => {
    await assertEmployeeCompetencyActor(tx, {
      userId,
      companyId,
      action: EMPLOYEE_COMPETENCY_ACTIONS.APPROVE,
    });

    const row = await tx.employeeCompetency.findFirst({
      where: { id: employeeCompetencyId, companyId },
      select: { id: true, status: true, competencyId: true, currentLevelId: true },
    });

    if (!row) {
      throw createError("رکورد شایستگی کارمند پیدا نشد", 404, "EMPLOYEE_COMPETENCY_NOT_FOUND");
    }

    if (row.status === "APPROVED") {
      throw createError(
        "این شایستگی قبلاً تأیید شده است",
        409,
        "EMPLOYEE_COMPETENCY_ALREADY_APPROVED",
      );
    }

    return tx.employeeCompetency.update({
      where: { id: row.id },
      data: { status: "APPROVED" },
      select: competencySelect,
    });
  });
};

export const rejectEmployeeCompetency = async (
  prisma,
  { userId, companyId, employeeCompetencyId, reason },
) => {
  return prisma.$transaction(async (tx) => {
    await assertEmployeeCompetencyActor(tx, {
      userId,
      companyId,
      action: EMPLOYEE_COMPETENCY_ACTIONS.APPROVE,
    });

    const row = await tx.employeeCompetency.findFirst({
      where: { id: employeeCompetencyId, companyId },
      select: competencySelect,
    });

    if (!row) {
      throw createError("رکورد شایستگی کارمند پیدا نشد", 404, "EMPLOYEE_COMPETENCY_NOT_FOUND");
    }

    if (row.status !== "PENDING") {
      throw createError(
        "فقط رکوردهای در انتظار تأیید قابل رد هستند",
        409,
        "EMPLOYEE_COMPETENCY_NOT_PENDING",
      );
    }

    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        action: "EMPLOYEE_COMPETENCY_REJECTED",
        entityType: "EMPLOYEE_COMPETENCY",
        entityId: row.id,
        oldValues: { status: row.status },
        newValues: { status: "PENDING", reason },
      },
    });

    return {
      ...row,
      rejectionRecorded: true,
      reason,
    };
  });
};