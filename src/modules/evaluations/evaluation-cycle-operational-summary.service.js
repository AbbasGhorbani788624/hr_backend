/**
 * Read-only operational signals for cycle list/detail UX (no status mutations).
 */

export const allPhaseDeadlinesPassedForCycle = (cycle, now = new Date()) => {
  const ends = [cycle.initialEndsAt, cycle.duringEndsAt, cycle.finalEndsAt]
    .filter(Boolean)
    .map((value) => new Date(value).getTime());
  if (ends.length < 3) {
    return false;
  }
  return ends.every((ms) => !Number.isNaN(ms) && ms <= now.getTime());
};

export const rollupAssignmentsForOperational = (assignments) => {
  let active = 0;
  let completed = 0;
  let closed = 0;
  const activeFinalAssignmentIds = [];

  for (const row of assignments) {
    if (row.status === "ACTIVE" || row.status === "PENDING") {
      active += 1;
    } else if (row.status === "COMPLETED") {
      completed += 1;
    } else if (row.status === "CLOSED") {
      closed += 1;
    }
    if (row.status === "ACTIVE" && row.currentPhase === "FINAL") {
      activeFinalAssignmentIds.push(row.id);
    }
  }

  return {
    active,
    completed,
    closed,
    activeFinalAssignmentIds,
    assignmentCount: assignments.length,
  };
};

export const countAwaitingPublishForAssignmentIds = async (
  prisma,
  { companyId, assignmentIds },
) => {
  if (!assignmentIds.length) {
    return 0;
  }
  const submittedForms = await prisma.evaluationFormResponse.findMany({
    where: {
      companyId,
      assignmentId: { in: assignmentIds },
      status: "SUBMITTED",
    },
    select: { assignmentId: true },
  });
  const submittedIds = submittedForms.map((row) => row.assignmentId);
  if (!submittedIds.length) {
    return 0;
  }
  const publishedResults = await prisma.evaluationResult.findMany({
    where: {
      companyId,
      assignmentId: { in: submittedIds },
      status: "PUBLISHED",
    },
    select: { assignmentId: true },
  });
  const publishedSet = new Set(publishedResults.map((row) => row.assignmentId));
  return submittedIds.filter((id) => !publishedSet.has(id)).length;
};

export const buildCycleOperationalSummary = ({
  cycle,
  rollup,
  awaitingPublishCount,
  now = new Date(),
}) => {
  const openAssignmentCount = rollup.active;
  return {
    openAssignmentCount,
    terminalAssignmentCount: rollup.completed + rollup.closed,
    awaitingPublishCount,
    allPhaseDeadlinesPassed: allPhaseDeadlinesPassedForCycle(cycle, now),
    allAssignmentsTerminal:
      rollup.assignmentCount > 0 && openAssignmentCount === 0,
  };
};

/**
 * Batch load operational summaries for many cycles (fixed query count, no N+1).
 */
export const loadOperationalSummariesByCycleId = async (
  prisma,
  { companyId, cycles, now = new Date() },
) => {
  const summaries = new Map();
  const activeCycles = cycles.filter((cycle) => cycle.status === "ACTIVE");
  if (!activeCycles.length) {
    return summaries;
  }

  const cycleIds = activeCycles.map((cycle) => cycle.id);
  const assignmentRows = await prisma.evaluationAssignment.findMany({
    where: { companyId, cycleId: { in: cycleIds } },
    select: {
      id: true,
      cycleId: true,
      status: true,
      currentPhase: true,
    },
  });

  const assignmentsByCycleId = new Map();
  for (const row of assignmentRows) {
    const bucket = assignmentsByCycleId.get(row.cycleId) ?? [];
    bucket.push(row);
    assignmentsByCycleId.set(row.cycleId, bucket);
  }

  const allActiveFinalIds = assignmentRows
    .filter((row) => row.status === "ACTIVE" && row.currentPhase === "FINAL")
    .map((row) => row.id);

  const awaitingByAssignmentId = new Map();
  if (allActiveFinalIds.length > 0) {
    const submittedForms = await prisma.evaluationFormResponse.findMany({
      where: {
        companyId,
        assignmentId: { in: allActiveFinalIds },
        status: "SUBMITTED",
      },
      select: { assignmentId: true },
    });
    const submittedIds = submittedForms.map((row) => row.assignmentId);
    let publishedSet = new Set();
    if (submittedIds.length > 0) {
      const publishedResults = await prisma.evaluationResult.findMany({
        where: {
          companyId,
          assignmentId: { in: submittedIds },
          status: "PUBLISHED",
        },
        select: { assignmentId: true },
      });
      publishedSet = new Set(publishedResults.map((row) => row.assignmentId));
    }
    for (const id of submittedIds) {
      if (!publishedSet.has(id)) {
        awaitingByAssignmentId.set(id, true);
      }
    }
  }

  for (const cycle of activeCycles) {
    const rollup = rollupAssignmentsForOperational(
      assignmentsByCycleId.get(cycle.id) ?? [],
    );
    const awaitingPublishCount = rollup.activeFinalAssignmentIds.filter((id) =>
      awaitingByAssignmentId.has(id),
    ).length;
    summaries.set(
      cycle.id,
      buildCycleOperationalSummary({
        cycle,
        rollup,
        awaitingPublishCount,
        now,
      }),
    );
  }

  return summaries;
};