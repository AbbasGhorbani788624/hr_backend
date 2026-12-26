const PHASE_KINDS = ["INITIAL", "DURING", "FINAL"];

export const resolveAssignmentFailedPhase = (assignment) => {
  if (assignment.status !== "CLOSED") {
    return null;
  }
  if (assignment.closeReason === "INITIAL_GOAL_AGREEMENT_EXPIRED") {
    return "INITIAL";
  }
  if (assignment.closeReason === "PHASE_TASKS_INCOMPLETE") {
    return assignment.currentPhase ?? "FINAL";
  }
  if (assignment.currentPhase) {
    return assignment.currentPhase;
  }
  return null;
};

const mapPhaseStoreStatusToDisplay = (storeStatus) => {
  if (storeStatus === "UPCOMING") {
    return "PENDING";
  }
  if (storeStatus === "OPEN") {
    return "OPEN";
  }
  if (storeStatus === "CLOSED") {
    return "COMPLETED";
  }
  return storeStatus;
};

export const buildAssignmentPhaseTimeline = (assignment, now = new Date()) => {
  const failedPhase = resolveAssignmentFailedPhase(assignment);
  const nowMs = now.getTime();
  const phasesByKind = new Map(
    (assignment.phases ?? []).map((phase) => [phase.phase, phase]),
  );

  return PHASE_KINDS.map((kind) => {
    const phase = phasesByKind.get(kind);
    if (!phase) {
      return {
        phase: kind,
        status: "PENDING",
        opensAt: null,
        closesAt: null,
        closedAt: null,
        remainingMs: null,
        awaitingSchedule: false,
        expiredReason: null,
      };
    }

    let status = mapPhaseStoreStatusToDisplay(phase.status);
    if (assignment.status === "COMPLETED" && phase.status === "CLOSED") {
      status = "COMPLETED";
    } else if (failedPhase === kind) {
      status = "EXPIRED";
    } else if (
      assignment.status === "CLOSED" &&
      phase.status === "CLOSED" &&
      failedPhase &&
      PHASE_KINDS.indexOf(kind) < PHASE_KINDS.indexOf(failedPhase)
    ) {
      status = "COMPLETED";
    }

    const opensAtMs = phase.opensAt ? new Date(phase.opensAt).getTime() : null;
    const closesAtMs = phase.closesAt ? new Date(phase.closesAt).getTime() : null;
    const remainingMs =
      phase.status === "OPEN" && closesAtMs != null
        ? Math.max(0, closesAtMs - nowMs)
        : null;

    const currentIdx = assignment.currentPhase
      ? PHASE_KINDS.indexOf(assignment.currentPhase)
      : -1;
    const kindIdx = PHASE_KINDS.indexOf(kind);
    const awaitingSchedule =
      assignment.status === "ACTIVE" &&
      phase.status === "UPCOMING" &&
      opensAtMs != null &&
      opensAtMs <= nowMs &&
      kindIdx === currentIdx + 1;

    return {
      id: phase.id,
      phase: phase.phase,
      status,
      storeStatus: phase.status,
      opensAt: phase.opensAt,
      closesAt: phase.closesAt,
      closedAt: phase.closedAt,
      remainingMs,
      awaitingSchedule,
      expiredReason:
        status === "EXPIRED" ? assignment.closeReasonDetail ?? null : null,
    };
  });
};

export const resolveCurrentPhaseRemainingMs = (assignment, now = new Date()) => {
  const current = assignment.phases?.find((p) => p.phase === assignment.currentPhase);
  if (!current || current.status !== "OPEN") {
    return null;
  }
  return Math.max(0, new Date(current.closesAt).getTime() - now.getTime());
};

export const isPhasePastDeadlineButOpen = (assignment, now = new Date()) => {
  const current = assignment.phases?.find((p) => p.phase === assignment.currentPhase);
  if (!current || current.status !== "OPEN") {
    return false;
  }
  return new Date(current.closesAt) < now;
};

export const NEAR_DEADLINE_MS = 72 * 60 * 60 * 1000;

export const enrichAssignmentParticipationFields = (mappedRow, now = new Date()) => {
  return {
    ...mappedRow,
    phaseOverdue: isPhasePastDeadlineButOpen(mappedRow, now),
    currentPhaseRemainingMs: resolveCurrentPhaseRemainingMs(mappedRow, now),
    phaseTimeline: buildAssignmentPhaseTimeline(mappedRow, now),
    failedPhase: resolveAssignmentFailedPhase(mappedRow),
  };
};