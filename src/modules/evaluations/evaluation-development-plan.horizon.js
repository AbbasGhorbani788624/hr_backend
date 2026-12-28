/** @readonly */
export const EVALUATION_DEVELOPMENT_HORIZONS = {
  ONE_MONTH: "ONE_MONTH",
  ONE_TO_THREE_MONTHS: "ONE_TO_THREE_MONTHS",
  THREE_TO_SIX_MONTHS: "THREE_TO_SIX_MONTHS",
  SIX_TO_TWELVE_MONTHS: "SIX_TO_TWELVE_MONTHS",
  TWELVE_TO_TWENTY_FOUR_MONTHS: "TWELVE_TO_TWENTY_FOUR_MONTHS",
};

/** Window length in calendar days from plan anchor date (inclusive). */
export const HORIZON_DAY_BOUNDS = {
  ONE_MONTH: { minDays: 1, maxDays: 30 },
  ONE_TO_THREE_MONTHS: { minDays: 31, maxDays: 90 },
  THREE_TO_SIX_MONTHS: { minDays: 91, maxDays: 180 },
  SIX_TO_TWELVE_MONTHS: { minDays: 181, maxDays: 365 },
  TWELVE_TO_TWENTY_FOUR_MONTHS: { minDays: 366, maxDays: 730 },
};

export const HORIZON_LABELS_FA = {
  ONE_MONTH: "۱ ماه",
  ONE_TO_THREE_MONTHS: "۱ تا ۳ ماه",
  THREE_TO_SIX_MONTHS: "۳ تا ۶ ماه",
  SIX_TO_TWELVE_MONTHS: "۶ تا ۱۲ ماه",
  TWELVE_TO_TWENTY_FOUR_MONTHS: "۱۲ تا ۲۴ ماه",
};