const SUPER_ADMIN_MEMBERSHIP = {
  companyId: null,
  role: { is: { companyId: null, code: "SUPER_ADMIN" } },
};

const COMPANY_ADMIN_MEMBERSHIP = {
  companyId: { not: null },
  role: { is: { companyId: null, code: "COMPANY_ADMIN" } },
};

const SUPER_ADMIN_USER = {
  companyRoles: { some: SUPER_ADMIN_MEMBERSHIP },
};

const COMPANY_ADMIN_USER = {
  companyRoles: { some: COMPANY_ADMIN_MEMBERSHIP },
};

const managementActions = [
  "COMPANY_CREATED",
  "COMPANY_UPDATED",
  "COMPANY_REACTIVATED",
  "COMPANY_DEACTIVATED",
  "COMPANY_ADMIN_CREATED",
  "COMPANY_USER_CREATED",
  "COMPANY_USER_UPDATED",
];

export const getDashboardCounts = async (prisma, { recentSince, now }) => {
  const [
    companyTotal,
    companyActive,
    companyInactive,
    companyRecent,
    userTotal,
    userActive,
    userInactive,
    superAdmins,
    companyAdmins,
    regularUsers,
  ] = await Promise.all([
    prisma.company.count(),
    prisma.company.count({ where: { isActive: true } }),
    prisma.company.count({ where: { isActive: false } }),
    prisma.company.count({
      where: { createdAt: { gte: recentSince, lte: now } },
    }),
    prisma.user.count(),
    prisma.user.count({ where: { isActive: true } }),
    prisma.user.count({ where: { isActive: false } }),
    prisma.user.count({ where: SUPER_ADMIN_USER }),
    prisma.user.count({
      where: {
        AND: [
          COMPANY_ADMIN_USER,
          { NOT: SUPER_ADMIN_USER },
        ],
      },
    }),
    prisma.user.count({
      where: {
        NOT: [SUPER_ADMIN_USER, COMPANY_ADMIN_USER],
      },
    }),
  ]);

  return {
    companies: {
      total: companyTotal,
      active: companyActive,
      inactive: companyInactive,
      createdRecently: companyRecent,
    },
    users: {
      total: userTotal,
      active: userActive,
      inactive: userInactive,
      superAdmins,
      companyAdmins,
      regularUsers,
    },
  };
};

export const getCreationTrends = async (
  prisma,
  { trendStart, nextMonthStart },
) => {
  const [companyRows, userRows] = await Promise.all([
    prisma.$queryRaw`
      SELECT date_trunc('month', "created_at") AS "month",
             COUNT(*)::int AS "count"
      FROM "companies"
      WHERE "created_at" >= ${trendStart}
        AND "created_at" < ${nextMonthStart}
      GROUP BY 1
      ORDER BY 1
    `,
    prisma.$queryRaw`
      SELECT date_trunc('month', "created_at") AS "month",
             COUNT(*)::int AS "count"
      FROM "users"
      WHERE "created_at" >= ${trendStart}
        AND "created_at" < ${nextMonthStart}
      GROUP BY 1
      ORDER BY 1
    `,
  ]);

  return { companyRows, userRows };
};

export const getRecentDashboardRecords = async (prisma) => {
  const [companies, users, managementActivities] = await Promise.all([
    prisma.company.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 6,
      select: {
        id: true,
        name: true,
        isActive: true,
        createdAt: true,
      },
    }),
    prisma.user.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 6,
      select: {
        id: true,
        username: true,
        isActive: true,
        createdAt: true,
      },
    }),
    prisma.auditLog.findMany({
      where: { action: { in: managementActions } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 8,
      select: {
        id: true,
        action: true,
        createdAt: true,
        company: {
          select: { id: true, name: true },
        },
        user: {
          select: {
            id: true,
            username: true,
          },
        },
      },
    }),
  ]);

  return { companies, users, managementActivities };
};
