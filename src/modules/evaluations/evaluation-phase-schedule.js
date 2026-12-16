import { createError } from "../../errors/error.js";
import { parseDate, parseDateTime } from "../../utils/dates.js";

export const assertCycleScheduleValid = ({
  startDate,
  endDate,
  initialEndsAt,
  duringEndsAt,
  finalEndsAt,
}) => {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  const initialEnd = parseDateTime(initialEndsAt);
  const duringEnd = parseDateTime(duringEndsAt);
  const finalEnd = parseDateTime(finalEndsAt);

  if (
    !start ||
    !end ||
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    end < start
  ) {
    throw createError("تاریخ پایان دوره قبل از شروع است", 422, "INVALID_CYCLE_DATES");
  }
  if (
    [initialEnd, duringEnd, finalEnd].some(
      (date) => !date || Number.isNaN(date.getTime()),
    ) ||
    !(initialEnd < duringEnd && duringEnd < finalEnd)
  ) {
    throw createError(
      "مهلت مراحل باید به ترتیب اولیه، حین دوره و پایانی باشد",
      422,
      "INVALID_PHASE_SCHEDULE",
    );
  }
};

export const buildPhaseRowsForAssignment = (cycle) => {
  const start = new Date(cycle.startDate);
  return [
    {
      phase: "INITIAL",
      status: "UPCOMING",
      opensAt: start,
      closesAt: cycle.initialEndsAt,
    },
    {
      phase: "DURING",
      status: "UPCOMING",
      opensAt: cycle.initialEndsAt,
      closesAt: cycle.duringEndsAt,
    },
    {
      phase: "FINAL",
      status: "UPCOMING",
      opensAt: cycle.duringEndsAt,
      closesAt: cycle.finalEndsAt,
    },
  ];
};