/**
 * کلیدهای شمارنده و پیشوند نمایشی کدهای خودکار (PREFIX-00001).
 * عنوان یا نام رکورد در تولید کد دخالت ندارد.
 */
export const CODE_SEQUENCE_DEFINITIONS = {
  UNIT: { prefix: "UNIT", padLength: 5 },
  JOB: { prefix: "JOB", padLength: 5 },
  POS: { prefix: "POS", padLength: 5 },
  EMP: { prefix: "EMP", padLength: 5 },
  JF: { prefix: "JF", padLength: 5 },
  OL: { prefix: "OL", padLength: 5 },
  JL: { prefix: "JL", padLength: 5 },
  COMP: { prefix: "COMP", padLength: 5 },
  /** هدف عملکردی سازمانی (کد در measurement_method) */
  PG: { prefix: "PG", padLength: 5 },
};

/** @typedef {keyof typeof CODE_SEQUENCE_DEFINITIONS} CodeSequenceKey */