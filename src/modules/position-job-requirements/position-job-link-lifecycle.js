import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

export const POSITION_JOB_LINK_STATUS = Object.freeze({
  ACTIVE: "ACTIVE",
  EXPIRED: "EXPIRED",
  SCHEDULED: "SCHEDULED",
});

/**
 * وضعیت چرخه عمر ارتباط پست–شغل نسبت به asOfDate.
 * هم‌تراز با isIntervalValidOnDate: validFrom شامل، validTo انحصاری.
 */
export const resolvePositionJobLinkLifecycleStatus = (
  { validFrom, validTo },
  asOfDate,
) => {
  const asOf = toDateOnly(asOfDate);
  const start = toDateOnly(validFrom);
  if (start > asOf) {
    return POSITION_JOB_LINK_STATUS.SCHEDULED;
  }
  if (validTo != null && toDateOnly(validTo) <= asOf) {
    return POSITION_JOB_LINK_STATUS.EXPIRED;
  }
  return POSITION_JOB_LINK_STATUS.ACTIVE;
};