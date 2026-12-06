import {
  approveGoalDefinition,
  createGoalAlignment,
  createGoalDefinition,
  linkOperationalGoalToDefinition,
} from "../src/modules/goal-definitions/goal-definition.service.js";
import { createDraftEntityProfile } from "../src/modules/entity-profile/entity-profile.service.js";
import { date, decimal } from "./demo-utils.js";

const COMPANY_GOAL = {
  title: "افزایش بهره‌وری و کیفیت خدمات دیجیتال",
  description: "ارتقای کیفیت خدمات و افزایش بهره‌وری عملیاتی شرکت فناوری راتور",
  kpi: "امتیاز کیفیت خدمات و بهره‌وری عملیاتی",
  baselineValue: 70,
  targetValue: 85,
  weight: 100,
  sortOrder: 1,
};

const departmentGoals = {
  "CEO-OFFICE": ["بهبود تصمیم‌گیری و راهبری سازمانی", 75, 90],
  "PEOPLE-VP": ["توسعه سرمایه انسانی و ارتقای تجربه کارکنان", 70, 85],
  "HR-MGMT": ["بهبود اثربخشی خدمات منابع انسانی", 70, 90],
  RECRUITING: ["کاهش زمان جذب و افزایش کیفیت استخدام", 45, 30],
  TRAINING: ["افزایش پوشش و اثربخشی آموزش کارکنان", 70, 90],
  COMPENSATION: ["افزایش دقت و شفافیت جبران خدمات", 85, 97],
  PERFORMANCE: ["افزایش تکمیل و کیفیت ارزیابی عملکرد", 65, 95],
  "OD-MGMT": ["بهبود انطباق ساختار و نقش‌های سازمانی", 70, 90],
  "ORG-DESIGN": ["تکمیل و بازنگری شرح پست‌های سازمانی", 70, 95],
  "COMPETENCY-DEV": ["افزایش پوشش مدل شایستگی‌ها", 60, 90],
  "FINANCE-VP": ["افزایش دقت برنامه‌ریزی و کنترل مالی", 85, 97],
  "FINANCE-MGMT": ["بهبود دقت گزارشگری مالی", 90, 99],
  ACCOUNTING: ["افزایش دقت و به‌موقع بودن ثبت‌های حسابداری", 90, 99],
  TREASURY: ["بهبود پیش‌بینی جریان نقدی و پرداخت‌ها", 80, 95],
  "IT-VP": ["ارتقای کیفیت و پایداری خدمات فناوری", 80, 95],
  "SOFTWARE-MGMT": ["بهبود کیفیت و سرعت تحویل نرم‌افزار", 75, 90],
  BACKEND: ["کاهش خطا و بهبود پایداری سرویس‌های Backend", 80, 95],
  FRONTEND: ["بهبود دسترس‌پذیری و کیفیت رابط کاربری", 80, 95],
  QA: ["افزایش پوشش آزمون و کاهش خطاهای انتشار", 70, 90],
  INFRASTRUCTURE: ["افزایش دسترس‌پذیری زیرساخت", 99, 99.9],
  "SALES-VP": ["رشد فروش سازمانی و رضایت مشتریان", 75, 90],
  "ENTERPRISE-SALES": ["افزایش نرخ تبدیل فرصت‌های فروش سازمانی", 20, 32],
  "MARKETING-VP": ["افزایش اثربخشی بازاریابی و رشد بازار", 70, 90],
  "DIGITAL-MARKETING": ["افزایش تعامل و تبدیل کانال‌های دیجیتال", 70, 90],
};

const individualGoals = {
  "ratoor.admin": ["بهبود راهبری خدمات مدیریتی شرکت", "تکمیل درخواست‌های مدیریتی در زمان توافق‌شده"],
  "ratoor.ceo": ["پایش تحقق اولویت‌های راهبردی شرکت", "برگزاری بازبینی منظم شاخص‌های کلیدی"],
  "ratoor.hrmgr": ["بهبود اثربخشی خدمات منابع انسانی", "تکمیل برنامه‌های کلیدی منابع انسانی در موعد مقرر"],
  "ratoor.hrlead": ["افزایش کیفیت و به‌موقع بودن عملیات منابع انسانی", "پایش و تکمیل درخواست‌های تیم در بازه توافق‌شده"],
  "ratoor.specialist": ["کاهش میانگین زمان جذب و استخدام", "تکمیل فرآیندهای جذب در زمان استاندارد"],
  "ratoor.recruiter": ["بهبود کیفیت غربالگری و جذب نیرو", "افزایش تناسب نامزدهای معرفی‌شده برای مصاحبه"],
  "ratoor.training": ["تکمیل برنامه آموزشی کارکنان", "اجرای برنامه‌های آموزشی مورد توافق"],
  "ratoor.finmgr": ["بهبود دقت گزارش‌های مالی دوره‌ای", "ارائه گزارش مالی کامل در موعد مقرر"],
  "ratoor.accountant": ["افزایش دقت ثبت‌های حسابداری", "کاهش اصلاحیه‌های ثبت و مغایرت‌های دوره‌ای"],
  "ratoor.cto": ["ارتقای پایداری و امنیت خدمات فناوری", "پیگیری اولویت‌های فنی و ریسک‌های عملیاتی"],
  "ratoor.backend": ["کاهش خطاهای سرویس‌های Backend", "تحویل تغییرات آزمون‌پذیر و مستند"],
  "ratoor.frontend": ["بهبود کیفیت رابط کاربری", "تحویل قابلیت‌های دسترس‌پذیر و واکنش‌گرا"],
  "ratoor.qa": ["افزایش پوشش آزمون نرم‌افزار", "اجرای سناریوهای رگرسیون برای انتشارها"],
  "ratoor.sales": ["افزایش نرخ تبدیل فرصت‌های فروش", "پیگیری سرنخ‌ها و ثبت دقیق وضعیت فرصت‌ها"],
  "ratoor.marketing": ["افزایش اثربخشی کمپین‌های دیجیتال", "گزارش‌گیری و بهینه‌سازی کمپین‌ها بر اساس شاخص‌ها"],
};

const ownerWhere = (scope, owner) => ({
  companyId: owner.companyId,
  scope,
  departmentId: owner.departmentId ?? null,
  positionId: owner.positionId ?? null,
  jobId: owner.jobId ?? null,
  employeeId: owner.employeeId ?? null,
});

async function findOrCreateGoalProfile(prisma, { companyId, scope, owner, createdById }) {
  const where = ownerWhere(scope, { ...owner, companyId });
  const profiles = await prisma.entityProfile.findMany({
    where,
    orderBy: { version: "desc" },
  });
  let profile =
    profiles.find((row) => ["DRAFT", "PENDING_APPROVAL"].includes(row.status)) ??
    profiles.find((row) => row.status === "ACTIVE");

  if (!profile) {
    const version = (profiles[0]?.version ?? 0) + 1;
    profile = await createDraftEntityProfile(prisma, {
      companyId,
      scope,
      owner,
      createdById,
      version,
      effectiveFrom: date("2026-01-01"),
    });
  }

  return profile;
}

async function ensureGoalDefinition(prisma, {
  companyId,
  profileId,
  createdById,
  title,
  description,
  kpi,
  baselineValue,
  targetValue,
  direction = "INCREASE",
  unit = "درصد",
  weight = 100,
  sortOrder = 1,
}) {
  const existing = await prisma.performanceGoalDefinition.findFirst({
    where: { companyId, profileId, title },
  });
  let definition = existing;
  if (!definition) {
    definition = await createGoalDefinition(prisma, {
      companyId,
      profileId,
      createdById,
      actorUserId: createdById,
      title,
      description,
      kpi,
      measurementType: "PERCENTAGE",
      baselineValue,
      targetValue,
      measurementDirection: direction,
      unit,
      weight,
      priority: 1,
      sortOrder,
      dataSource: "INTERNAL",
      measurementFrequency: "HALF_YEARLY",
      validFrom: "2026-01-01",
      validTo: "2026-06-30",
      measurementMethod: "اندازه‌گیری شاخص دوره‌ای و ثبت گزارش پایان دوره",
      source: "ADMIN",
      initialStatus: "DRAFT",
    });
  }

  if (definition.status !== "ACTIVE") {
    return approveGoalDefinition(prisma, {
      companyId,
      id: definition.id,
      approvedById: createdById,
      actorUserId: createdById,
    });
  }
  return definition;
}

async function ensureAlignment(prisma, {
  companyId,
  fromDefinition,
  toDefinition,
  createdById,
}) {
  const existing = await prisma.goalAlignment.findFirst({
    where: {
      companyId,
      fromDefinitionId: fromDefinition.id,
      toDefinitionId: toDefinition.id,
      alignmentType: "VERTICAL",
    },
  });
  if (existing) return existing;

  const reverse = await prisma.goalAlignment.findFirst({
    where: {
      companyId,
      fromDefinitionId: toDefinition.id,
      toDefinitionId: fromDefinition.id,
    },
  });
  if (reverse) {
    throw new Error(
      `Existing reverse goal alignment conflicts with the demo hierarchy: ${fromDefinition.title} -> ${toDefinition.title}`,
    );
  }

  return createGoalAlignment(prisma, {
    companyId,
    fromDefinitionId: fromDefinition.id,
    toDefinitionId: toDefinition.id,
    alignmentType: "VERTICAL",
    createdById,
    actorUserId: createdById,
  });
}

const operationalGoalDescription = (title, description) =>
  `${description} شاخص اجرایی مرتبط: ${title}.`;

async function ensureOperationalGoal(prisma, {
  companyId,
  cycle,
  employee,
  positionAssignment,
  definition,
  createdById,
}) {
  const existingByDefinition = await prisma.performanceGoal.findFirst({
    where: {
      companyId,
      cycleId: cycle.id,
      employeeId: employee.id,
      goalDefinitionId: definition.id,
    },
  });
  if (existingByDefinition) return existingByDefinition;

  const existingByTitle = await prisma.performanceGoal.findFirst({
    where: {
      companyId,
      cycleId: cycle.id,
      employeeId: employee.id,
      title: definition.title,
    },
  });
  if (existingByTitle) {
    if (existingByTitle.goalDefinitionId) {
      throw new Error(
        `Operational goal "${definition.title}" is already linked to a different definition`,
      );
    }
    return linkOperationalGoalToDefinition(prisma, {
      companyId,
      performanceGoalId: existingByTitle.id,
      goalDefinitionId: definition.id,
      actorUserId: createdById,
    });
  }

  const goal = await prisma.performanceGoal.create({
    data: {
      companyId,
      cycleId: cycle.id,
      employeeId: employee.id,
      positionAssignmentId: positionAssignment?.id ?? null,
      title: definition.title,
      description: operationalGoalDescription(
        definition.title,
        definition.description ?? "هدف عملکردی فردی دوره",
      ),
      goalType: "INDIVIDUAL",
      weight: definition.weight ?? decimal(100),
      startDate: cycle.startDate,
      dueDate: cycle.endDate,
      status: "ACTIVE",
      createdById,
    },
  });
  return linkOperationalGoalToDefinition(prisma, {
    companyId,
    performanceGoalId: goal.id,
    goalDefinitionId: definition.id,
    actorUserId: createdById,
  });
}

function buildDepartmentParentByCode(departmentSpecs) {
  return Object.fromEntries(
    departmentSpecs.map(([code, , parentCode]) => [code, parentCode]),
  );
}

export async function seedDemoGoalHierarchy(prisma, {
  companyId,
  departments,
  departmentSpecs,
  employees,
  people,
  cycle,
  adminUserId,
}) {
  const companyProfile = await findOrCreateGoalProfile(prisma, {
    companyId,
    scope: "COMPANY",
    owner: {},
    createdById: adminUserId,
  });

  const companyGoal = await ensureGoalDefinition(prisma, {
    companyId,
    profileId: companyProfile.id,
    createdById: adminUserId,
    ...COMPANY_GOAL,
  });
  const departmentParentByCode = buildDepartmentParentByCode(departmentSpecs);
  const departmentDefinitions = {};
  const departmentIdsToCodes = new Map(
    Object.entries(departments).map(([code, department]) => [department.id, code]),
  );

  for (const [departmentCode, department] of Object.entries(departments)) {
    const [title, baselineValue, targetValue] =
      departmentGoals[departmentCode] ?? [
        `بهبود عملکرد واحد ${department.name}`,
        70,
        90,
      ];
    const profile = await findOrCreateGoalProfile(prisma, {
      companyId,
      scope: "DEPARTMENT",
      owner: { departmentId: department.id },
      createdById: adminUserId,
    });
    departmentDefinitions[departmentCode] = await ensureGoalDefinition(prisma, {
      companyId,
      profileId: profile.id,
      createdById: adminUserId,
      title,
      description: `تحقق اهداف واحد ${department.name} در راستای اولویت‌های سازمان`,
      kpi: `${title} - شاخص تحقق دوره‌ای`,
      baselineValue,
      targetValue,
      direction: departmentCode === "RECRUITING" ? "DECREASE" : "INCREASE",
    });
  }

  for (const [departmentCode, definition] of Object.entries(departmentDefinitions)) {
    const parentCode = departmentParentByCode[departmentCode];
    const parentDefinition = parentCode
      ? departmentDefinitions[parentCode]
      : companyGoal;
    if (!parentDefinition) {
      throw new Error(`Missing parent goal for department ${departmentCode}`);
    }
    await ensureAlignment(prisma, {
      companyId,
      fromDefinition: parentDefinition,
      toDefinition: definition,
      createdById: adminUserId,
    });
  }

  const employeeDefinitions = new Map();
  for (const [username, , , , positionCode, jobCode] of people) {
    const employee = employees[username];
    const positionAssignment = await prisma.employeePositionAssignment.findFirst({
      where: {
        companyId,
        employeeId: employee.id,
        isPrimary: true,
        status: "ACTIVE",
        deletedAt: null,
      },
      include: {
        position: { select: { departmentId: true } },
      },
      orderBy: { startDate: "desc" },
    });
    const profile = await findOrCreateGoalProfile(prisma, {
      companyId,
      scope: "EMPLOYEE",
      owner: { employeeId: employee.id },
      createdById: adminUserId,
    });

    let definitions = await prisma.performanceGoalDefinition.findMany({
      where: { companyId, profileId: profile.id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });

    if (definitions.length === 0) {
      const [title, description] =
        individualGoals[username] ?? [
          `بهبود نتایج شغلی ${jobCode}`,
          `تحقق انتظارات مرتبط با پست ${positionCode}`,
        ];
      const definition = await ensureGoalDefinition(prisma, {
        companyId,
        profileId: profile.id,
        createdById: adminUserId,
        title,
        description,
        kpi: `${title} - شاخص تحقق دوره‌ای`,
        baselineValue: 70,
        targetValue: 90,
      });
      definitions = [definition];
    }
    definitions = await Promise.all(
      definitions.map(async (definition) => {
        if (definition.status === "ACTIVE") return definition;
        return approveGoalDefinition(prisma, {
          companyId,
          id: definition.id,
          approvedById: adminUserId,
          actorUserId: adminUserId,
        });
      }),
    );

    employeeDefinitions.set(username, definitions);

    const workDepartmentCode = positionAssignment?.workDepartmentId
      ? departmentIdsToCodes.get(positionAssignment.workDepartmentId)
      : null;
    const positionDepartmentCode = Object.entries(departments).find(
      ([, department]) => department.id === positionAssignment?.position?.departmentId,
    )?.[0];
    const ownerDepartmentCode =
      workDepartmentCode ?? positionDepartmentCode ?? "CEO-OFFICE";
    const departmentDefinition =
      departmentDefinitions[ownerDepartmentCode] ??
      departmentDefinitions[positionDepartmentCode] ??
      departmentDefinitions["CEO-OFFICE"];

    if (!departmentDefinition) {
      throw new Error(`No department goal found for employee ${username}`);
    }

    for (const definition of definitions) {
      await ensureAlignment(prisma, {
        companyId,
        fromDefinition: departmentDefinition,
        toDefinition: definition,
        createdById: adminUserId,
      });
      await ensureOperationalGoal(prisma, {
        companyId,
        cycle,
        employee,
        positionAssignment,
        definition,
        createdById: adminUserId,
      });
    }
  }

  return {
    companyGoalDefinitions: 1,
    departmentGoalDefinitions: Object.keys(departmentDefinitions).length,
    employeeGoalDefinitions: [...employeeDefinitions.values()].reduce(
      (count, items) => count + items.length,
      0,
    ),
    goalAlignments: await prisma.goalAlignment.count({ where: { companyId } }),
  };
}
