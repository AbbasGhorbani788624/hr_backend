import {
  getCreationTrends,
  getDashboardCounts,
  getRecentDashboardRecords,
} from "./dashboard.repository.js";

const RECENT_DAYS = 30;
const TREND_MONTHS = 12;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

const getMonthKey = (date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;

const buildMonthlyTrend = (now, rows) => {
  const firstMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - TREND_MONTHS + 1, 1),
  );
  const countsByMonth = new Map(
    rows.map((row) => [getMonthKey(new Date(row.month)), Number(row.count)]),
  );

  return Array.from({ length: TREND_MONTHS }, (_, index) => {
    const month = new Date(
      Date.UTC(firstMonth.getUTCFullYear(), firstMonth.getUTCMonth() + index, 1),
    );
    const key = getMonthKey(month);
    return { month: key, count: countsByMonth.get(key) ?? 0 };
  });
};

export const getDashboardOverview = async (
  prisma,
  now = new Date(),
) => {
  const trendStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - TREND_MONTHS + 1, 1),
  );
  const nextMonthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  const recentSince = new Date(
    now.getTime() - RECENT_DAYS * MILLISECONDS_PER_DAY,
  );

  const [counts, trends, recent] = await Promise.all([
    getDashboardCounts(prisma, { recentSince, now }),
    getCreationTrends(prisma, { trendStart, nextMonthStart }),
    getRecentDashboardRecords(prisma),
  ]);

  return {
    generatedAt: now.toISOString(),
    period: {
      recentDays: RECENT_DAYS,
      trendMonths: TREND_MONTHS,
    },
    companies: {
      ...counts.companies,
      creationTrend: buildMonthlyTrend(now, trends.companyRows),
      recent: recent.companies,
    },
    users: {
      ...counts.users,
      creationTrend: buildMonthlyTrend(now, trends.userRows),
      recent: recent.users,
    },
    latestManagementActivities: recent.managementActivities,
  };
};
