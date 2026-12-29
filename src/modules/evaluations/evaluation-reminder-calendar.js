import { calendarTodayIso } from "../../utils/dates.js";

export const DEFAULT_REMINDER_TZ = "Asia/Tehran";

export const isoDateInTimeZone = (date, timeZone = DEFAULT_REMINDER_TZ) => {
  if (!date) {
    return null;
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
};

export const calendarDayDiff = (fromIso, toIso) => {
  if (!fromIso || !toIso) {
    return null;
  }
  const from = new Date(`${fromIso}T00:00:00.000Z`);
  const to = new Date(`${toIso}T00:00:00.000Z`);
  return Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
};

export const addCalendarDaysIso = (isoDay, days) => {
  const base = new Date(`${isoDay}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
};

/**
 * Loose UTC DateTime bounds so DB rows whose calendar day (in timeZone) falls in
 * [startIso, endIso] inclusive are not missed at day boundaries.
 */
export const dateTimeBoundsForCalendarSpan = (startIso, endIso) => {
  const start = new Date(`${startIso}T00:00:00.000Z`);
  const end = new Date(`${endIso}T00:00:00.000Z`);
  const gte = new Date(start.getTime() - 24 * 60 * 60 * 1000);
  const lt = new Date(end.getTime() + 2 * 24 * 60 * 60 * 1000);
  return { gte, lt };
};

export const calendarTodayInZone = (now = new Date(), timeZone = DEFAULT_REMINDER_TZ) =>
  isoDateInTimeZone(now, timeZone) ?? calendarTodayIso(timeZone);

export const deadlineMatchesCalendarDay = (
  deadline,
  targetDayIso,
  timeZone = DEFAULT_REMINDER_TZ,
) => isoDateInTimeZone(deadline, timeZone) === targetDayIso;

export const daysBeforeDeadline = (now, deadline, timeZone = DEFAULT_REMINDER_TZ) => {
  const deadlineDay = isoDateInTimeZone(deadline, timeZone);
  const today = calendarTodayInZone(now, timeZone);
  return calendarDayDiff(today, deadlineDay);
};

/**
 * UTC instant of 00:00:00 on `isoDay` in `timeZone` (for retention / cutoff queries).
 */
export const utcStartOfCalendarDayInTimeZone = (
  isoDay,
  timeZone = DEFAULT_REMINDER_TZ,
) => {
  if (!isoDay) {
    return null;
  }
  let low = new Date(`${isoDay}T00:00:00.000Z`).getTime() - 36 * 60 * 60 * 1000;
  let high = new Date(`${isoDay}T00:00:00.000Z`).getTime() + 36 * 60 * 60 * 1000;
  while (high - low > 500) {
    const mid = Math.floor((low + high) / 2);
    const midDay = isoDateInTimeZone(new Date(mid), timeZone);
    if (midDay < isoDay) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return new Date(high);
};

/**
 * Read notifications with createdAt before this instant (Tehran calendar) are
 * older than `retentionDays` full calendar days.
 */
export const readNotificationRetentionCutoffInstant = (
  now = new Date(),
  retentionDays,
  timeZone = DEFAULT_REMINDER_TZ,
) => {
  const today = calendarTodayInZone(now, timeZone);
  const oldestKeptDay = addCalendarDaysIso(today, -retentionDays);
  return utcStartOfCalendarDayInTimeZone(oldestKeptDay, timeZone);
};