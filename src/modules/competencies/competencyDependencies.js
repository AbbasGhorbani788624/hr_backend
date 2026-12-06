import { createError } from "../../errors/error.js";

const LIST_LIMIT = 40;

/** انتظارهای تاریخی (جایگزین‌شده) مانع حذف از بانک نیستند — فقط نسخهٔ فعلی/در حال ویرایش. */
export const BLOCKING_COMPETENCY_EXPECTATION_STATUSES = [
  "ACTIVE",
  "DRAFT",
  "PENDING_APPROVAL",
];

const blockingExpectationWhere = {
  status: { in: BLOCKING_COMPETENCY_EXPECTATION_STATUSES },
};

/** انتظار پست/شغل فیلد createdAt ندارند؛ مرتب‌سازی پایدار با شناسه. */
const ORDER_BY_ID_DESC = { id: "desc" };

export const DEPENDENCY_CATEGORY = {
  RESOLVABLE: "RESOLVABLE",
  REVIEW_REQUIRED: "REVIEW_REQUIRED",
  PROTECTED_HISTORICAL: "PROTECTED_HISTORICAL",
};

const expectationStatusLabels = {
  DRAFT: "پیش‌نویس",
  PENDING_APPROVAL: "در انتظار تأیید",
  ACTIVE: "فعال",
  SUPERSEDED: "جایگزین‌شده",
};

const competencyReferenceCounts = {
  jobCompetencies: true,
  jobCareerPathCompetencies: true,
  positionCompetencies: true,
  companyCompetencies: true,
  departmentCompetencies: true,
  personCompetencies: true,
  employeeCompetencies: true,
  performanceEvaluationItems: true,
  competencyAssessmentItems: true,
  developmentPlans: true,
  profileCompetencyEntries: true,
};

const formatPersonName = (person) => {
  if (!person) return "";
  return [person.firstName, person.lastName].filter(Boolean).join(" ").trim();
};

const formatEmployeeLabel = (employee) => {
  if (!employee) return "کارمند";
  const name = formatPersonName(employee.person);
  if (name) return name;
  if (employee.employeeCode) return `کارمند (${employee.employeeCode})`;
  return "کارمند";
};

const expectationsManagePath = (scope, ownerId) => {
  const params = new URLSearchParams({ tab: "competency", scope });
  if (scope !== "COMPANY" && ownerId) {
    params.set("ownerId", ownerId);
  }
  return `/expectations?${params.toString()}`;
};

const expectationStatusSuffix = (status) =>
  expectationStatusLabels[status] ?? status;

const pushExpectationRows = ({
  dependencies,
  rows,
  type,
  scope,
  ownerIdFromRow,
  ownerLabelFromRow,
  title,
}) => {
  for (const row of rows) {
    const ownerId = ownerIdFromRow(row);
    const ownerLabel = ownerLabelFromRow(row);
    dependencies.push({
      id: row.id,
      type,
      category: DEPENDENCY_CATEGORY.RESOLVABLE,
      title,
      ownerLabel,
      ownerId,
      status: row.status ?? null,
      statusLabel: row.status ? expectationStatusSuffix(row.status) : null,
      canResolve: true,
      resolveAction:
        "از صفحهٔ مدیریت عملکرد و شایستگی می‌توانید این مورد را حذف کنید.",
      managePath: expectationsManagePath(scope, ownerId),
      managePathLabel: "مشاهده و مدیریت در انتظارات",
      protectedReason: null,
    });
  }
};

export const competencyHasBlockingReferences = (countByRelation) =>
  Object.entries(countByRelation).some(
    ([relation, count]) =>
      competencyReferenceCounts[relation] && Number(count) > 0,
  );

export const collectCompetencyDependencies = async (
  prisma,
  { companyId, competencyId },
) => {
  const competency = await prisma.competency.findFirst({
    where: { id: competencyId, companyId },
    select: { id: true, name: true },
  });

  if (!competency) {
    throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
  }

  const dependencies = [];

  const [
    company,
    companyRows,
    departmentRows,
    positionRows,
    jobRows,
    careerPathRows,
    personRows,
    employeeRows,
    developmentPlans,
    profileEntries,
    evaluationItems,
    assessmentItems,
  ] = await Promise.all([
    prisma.company.findFirst({
      where: { id: companyId },
      select: { id: true, name: true },
    }),
    prisma.companyCompetency.findMany({
      where: { companyId, competencyId, ...blockingExpectationWhere },
      take: LIST_LIMIT,
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, profileId: true },
    }),
    prisma.departmentCompetency.findMany({
      where: { companyId, competencyId, ...blockingExpectationWhere },
      take: LIST_LIMIT,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        departmentId: true,
        department: { select: { name: true } },
      },
    }),
    prisma.positionCompetency.findMany({
      where: { companyId, competencyId, ...blockingExpectationWhere },
      take: LIST_LIMIT,
      orderBy: ORDER_BY_ID_DESC,
      select: {
        id: true,
        status: true,
        positionId: true,
        position: { select: { title: true } },
      },
    }),
    prisma.jobCompetency.findMany({
      where: { companyId, competencyId, ...blockingExpectationWhere },
      take: LIST_LIMIT,
      orderBy: ORDER_BY_ID_DESC,
      select: {
        id: true,
        status: true,
        jobId: true,
        job: { select: { title: true } },
      },
    }),
    prisma.jobCareerPathCompetency.findMany({
      where: { companyId, competencyId },
      take: LIST_LIMIT,
      select: {
        id: true,
        careerPathId: true,
        careerPath: {
          select: {
            fromJobId: true,
            toJobId: true,
            fromJob: { select: { title: true } },
            toJob: { select: { title: true } },
          },
        },
      },
    }),
    prisma.personCompetency.findMany({
      where: { companyId, competencyId },
      take: LIST_LIMIT,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        employeeId: true,
        employee: {
          select: {
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
      },
    }),
    prisma.employeeCompetency.findMany({
      where: { companyId, competencyId },
      take: LIST_LIMIT,
      select: {
        id: true,
        status: true,
        employeeId: true,
        employee: {
          select: {
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
      },
    }),
    prisma.competencyDevelopmentPlan.findMany({
      where: { companyId, competencyId },
      take: LIST_LIMIT,
      orderBy: { startDate: "desc" },
      select: {
        id: true,
        status: true,
        employeeId: true,
        employee: {
          select: {
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
      },
    }),
    prisma.profileCompetencyEntry.findMany({
      where: { companyId, competencyId },
      take: LIST_LIMIT,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        employeeId: true,
        section: { select: { kind: true, subject: true } },
      },
    }),
    prisma.performanceEvaluationItem.findMany({
      where: { companyId, competencyId },
      take: LIST_LIMIT,
      select: {
        id: true,
        criterionName: true,
        employeeId: true,
        evaluation: {
          select: {
            status: true,
            cycle: { select: { name: true } },
            employee: {
              select: {
                employeeCode: true,
                person: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    }),
    prisma.competencyAssessmentItem.findMany({
      where: { companyId, competencyId },
      take: LIST_LIMIT,
      select: {
        id: true,
        employeeId: true,
        assessment: {
          select: {
            status: true,
            cycle: { select: { name: true } },
            employee: {
              select: {
                employeeCode: true,
                person: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const companyOwnerLabel = company?.name ?? "شرکت";

  pushExpectationRows({
    dependencies,
    rows: companyRows,
    type: "COMPANY_EXPECTATION",
    scope: "COMPANY",
    ownerIdFromRow: () => companyId,
    ownerLabelFromRow: () => companyOwnerLabel,
    title: "شایستگی مرتبط در سطح شرکت",
  });

  pushExpectationRows({
    dependencies,
    rows: departmentRows,
    type: "DEPARTMENT_EXPECTATION",
    scope: "DEPARTMENT",
    ownerIdFromRow: (row) => row.departmentId,
    ownerLabelFromRow: (row) => row.department?.name ?? "واحد سازمانی",
    title: "شایستگی مرتبط در واحد سازمانی",
  });

  pushExpectationRows({
    dependencies,
    rows: positionRows,
    type: "POSITION_EXPECTATION",
    scope: "POSITION",
    ownerIdFromRow: (row) => row.positionId,
    ownerLabelFromRow: (row) => row.position?.title ?? "پست سازمانی",
    title: "شایستگی مرتبط در پست سازمانی",
  });

  pushExpectationRows({
    dependencies,
    rows: jobRows,
    type: "JOB_EXPECTATION",
    scope: "JOB",
    ownerIdFromRow: (row) => row.jobId,
    ownerLabelFromRow: (row) => row.job?.title ?? "شغل",
    title: "شایستگی مرتبط در شغل",
  });

  for (const row of careerPathRows) {
    const fromTitle = row.careerPath?.fromJob?.title ?? "شغل مبدأ";
    const toTitle = row.careerPath?.toJob?.title ?? "شغل مقصد";
    const fromJobId = row.careerPath?.fromJobId;
    dependencies.push({
      id: row.id,
      type: "JOB_CAREER_PATH",
      category: DEPENDENCY_CATEGORY.RESOLVABLE,
      title: "شایستگی در مسیر شغلی (ارتقا)",
      ownerLabel: `${fromTitle} ← ${toTitle}`,
      ownerId: fromJobId ?? null,
      status: null,
      statusLabel: null,
      canResolve: true,
      resolveAction:
        "در ساختار سازمان، الزام شایستگی این مسیر شغلی را ویرایش یا حذف کنید.",
      managePath: fromJobId
        ? `/structure?step=jobs&jobId=${encodeURIComponent(fromJobId)}`
        : "/structure?step=jobs",
      managePathLabel: "مشاهده در ساختار — مشاغل",
      protectedReason: null,
    });
  }

  for (const row of personRows) {
    const label = formatEmployeeLabel(row.employee);
    dependencies.push({
      id: row.id,
      type: "PERSON_EXPECTATION",
      category: DEPENDENCY_CATEGORY.RESOLVABLE,
      title: "انتظار اختصاصی کارمند",
      ownerLabel: label,
      ownerId: row.employeeId,
      status: row.status ?? null,
      statusLabel: row.status ? expectationStatusSuffix(row.status) : null,
      canResolve: true,
      resolveAction:
        "انتظار اختصاصی این کارمند را در پروفایل یا انتظارات مرتبط بردارید.",
      managePath: `/employees/${encodeURIComponent(row.employeeId)}`,
      managePathLabel: "مشاهده و مدیریت کارمند",
      protectedReason: null,
    });
  }

  for (const row of employeeRows) {
    const label = formatEmployeeLabel(row.employee);
    dependencies.push({
      id: row.id,
      type: "EMPLOYEE_COMPETENCY",
      category: DEPENDENCY_CATEGORY.REVIEW_REQUIRED,
      title: "سطح فعلی شایستگی کارمند",
      ownerLabel: label,
      ownerId: row.employeeId,
      status: row.status ?? null,
      statusLabel: row.status ?? null,
      canResolve: false,
      resolveAction:
        "پس از بررسی با منابع انسانی، سطح شایستگی کارمند را به‌روز یا آرشیو کنید.",
      managePath: `/employees/${encodeURIComponent(row.employeeId)}`,
      managePathLabel: "مشاهده کارمند",
      protectedReason: null,
    });
  }

  for (const row of developmentPlans) {
    const label = formatEmployeeLabel(row.employee);
    dependencies.push({
      id: row.id,
      type: "COMPETENCY_DEVELOPMENT_PLAN",
      category: DEPENDENCY_CATEGORY.REVIEW_REQUIRED,
      title: "برنامه توسعه شایستگی",
      ownerLabel: label,
      ownerId: row.employeeId,
      status: row.status ?? null,
      statusLabel: row.status ?? null,
      canResolve: false,
      resolveAction:
        "وضعیت برنامه توسعه را بررسی کنید؛ حذف خودکار برای حفظ پیگیری مجاز نیست.",
      managePath: `/employees/${encodeURIComponent(row.employeeId)}`,
      managePathLabel: "مشاهده کارمند",
      protectedReason: null,
    });
  }

  for (const row of profileEntries) {
    const sectionLabel = row.section
      ? `${row.section.subject} · ${row.section.kind}`
      : "بخش پروفایل";
    dependencies.push({
      id: row.id,
      type: "PROFILE_COMPETENCY_ENTRY",
      category: DEPENDENCY_CATEGORY.REVIEW_REQUIRED,
      title: "ورودی شایستگی در پروفایل",
      ownerLabel: sectionLabel,
      ownerId: row.employeeId,
      status: null,
      statusLabel: null,
      canResolve: false,
      resolveAction:
        "محتوای پروفایل کارمند را بازبینی کنید؛ حذف خودکار از بانک پشتیبانی نمی‌شود.",
      managePath: `/employees/${encodeURIComponent(row.employeeId)}`,
      managePathLabel: "مشاهده پروفایل کارمند",
      protectedReason: null,
    });
  }

  for (const row of evaluationItems) {
    const label = formatEmployeeLabel(row.evaluation?.employee);
    const cycleName = row.evaluation?.cycle?.name ?? "دوره ارزیابی";
    dependencies.push({
      id: row.id,
      type: "PERFORMANCE_EVALUATION_ITEM",
      category: DEPENDENCY_CATEGORY.PROTECTED_HISTORICAL,
      title: `آیتم ارزیابی عملکرد — ${row.criterionName || competency.name}`,
      ownerLabel: `${label} · ${cycleName}`,
      ownerId: row.employeeId,
      status: row.evaluation?.status ?? null,
      statusLabel: row.evaluation?.status ?? null,
      canResolve: false,
      resolveAction: null,
      managePath: `/employees/${encodeURIComponent(row.employeeId)}`,
      managePathLabel: "مشاهده سوابق کارمند",
      protectedReason:
        "این رکورد بخشی از پرونده ارزیابی عملکرد است و برای حفظ یکپارچگی گزارش‌ها قابل حذف خودکار نیست.",
    });
  }

  for (const row of assessmentItems) {
    const label = formatEmployeeLabel(row.assessment?.employee);
    const cycleName = row.assessment?.cycle?.name ?? "دوره ارزیابی شایستگی";
    dependencies.push({
      id: row.id,
      type: "COMPETENCY_ASSESSMENT_ITEM",
      category: DEPENDENCY_CATEGORY.PROTECTED_HISTORICAL,
      title: "آیتم ارزیابی شایستگی",
      ownerLabel: `${label} · ${cycleName}`,
      ownerId: row.employeeId,
      status: row.assessment?.status ?? null,
      statusLabel: row.assessment?.status ?? null,
      canResolve: false,
      resolveAction: null,
      managePath: `/employees/${encodeURIComponent(row.employeeId)}`,
      managePathLabel: "مشاهده سوابق کارمند",
      protectedReason:
        "سوابق ارزیابی شایستگی باید برای ممیزی و گزارش‌دهی حفظ شود؛ حذف شایستگی از بانک بدون از بین بردن این داده‌ها ممکن نیست.",
    });
  }

  const categorySummary = {
    [DEPENDENCY_CATEGORY.RESOLVABLE]: {
      count: 0,
      label: "قابل رفع",
    },
    [DEPENDENCY_CATEGORY.REVIEW_REQUIRED]: {
      count: 0,
      label: "نیازمند بررسی",
    },
    [DEPENDENCY_CATEGORY.PROTECTED_HISTORICAL]: {
      count: 0,
      label: "تاریخی و محافظت‌شده",
    },
  };

  for (const item of dependencies) {
    categorySummary[item.category].count += 1;
  }

  return {
    competencyId: competency.id,
    competencyName: competency.name,
    canDelete: dependencies.length === 0,
    dependencies,
    categorySummary,
  };
};

export const buildCompetencyInUsePayload = (impact) => ({
  canDelete: false,
  dependencies: impact.dependencies,
  categorySummary: impact.categorySummary,
});

/**
 * خطوط انتظار تاریخی (مثلاً SUPERSEDED) در گزارش وابستگی مانع نیستند،
 * اما FK آن‌ها باید قبل از حذف شایستگی از بانک پاک شود.
 */
export const purgeExpectationJunctionRowsForCompetencyDelete = async (
  tx,
  { companyId, competencyId },
) => {
  await Promise.all([
    tx.companyCompetency.deleteMany({ where: { companyId, competencyId } }),
    tx.departmentCompetency.deleteMany({ where: { companyId, competencyId } }),
    tx.positionCompetency.deleteMany({ where: { companyId, competencyId } }),
    tx.jobCompetency.deleteMany({ where: { companyId, competencyId } }),
  ]);
};