export const MANAGER_RANKING_MIN_SAMPLE = 3;

export const MANAGER_RANKING_MAX_RESULTS = 3;

export const computeManagerPerformanceScore = (completed, closed, total) => {
  if (!total || total <= 0) {
    return 0;
  }
  const completionRate = completed / total;
  const stoppedRate = closed / total;
  const raw = completionRate - 0.5 * stoppedRate;
  return Math.min(1, Math.max(0, raw));
};

/**
 * @param {Array<{ managerEmployeeId: string, managerName: string, departmentId: string, departmentName: string, total: number, completed: number, closed: number }>} rows
 */
export const rankManagerPerformanceRows = (rows) => {
  const eligible = rows.filter((row) => row.total >= MANAGER_RANKING_MIN_SAMPLE);
  const sorted = [...eligible].sort((a, b) => {
    const scoreA = computeManagerPerformanceScore(a.completed, a.closed, a.total);
    const scoreB = computeManagerPerformanceScore(b.completed, b.closed, b.total);
    if (scoreB !== scoreA) {
      return scoreB - scoreA;
    }
    if (a.closed !== b.closed) {
      return a.closed - b.closed;
    }
    if (b.completed !== a.completed) {
      return b.completed - a.completed;
    }
    return a.managerName.localeCompare(b.managerName, "fa");
  });

  return sorted.slice(0, MANAGER_RANKING_MAX_RESULTS).map((row) => {
    const completionRate = row.total > 0 ? row.completed / row.total : 0;
    const score = computeManagerPerformanceScore(row.completed, row.closed, row.total);
    return {
      ...row,
      completionRate,
      score,
    };
  });
};