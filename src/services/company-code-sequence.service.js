import { createError } from "../errors/error.js";
import { CODE_SEQUENCE_DEFINITIONS } from "../config/code-sequences.js";

const FORMATTED_CODE_REGEX = /^[A-Z]+-\d+$/;

export const formatSequentialCode = (prefix, number, padLength) =>
  `${prefix}-${String(number).padStart(padLength, "0")}`;

/**
 * بیشینهٔ پسوند عددی موجود برای الگوی PREFIX-NNNNN در جدول مربوطه (رکوردهای قدیمی و seed).
 * کدهای دستی/legacy که با الگو جور نیستند (مثل BOARD، BACKEND-DEVELOPER) نادیده گرفته می‌شوند.
 */
const baselineQueries = {
  UNIT: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM departments
      WHERE company_id = ${companyId}::uuid AND code IS NOT NULL
    `,
  JOB: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM jobs
      WHERE company_id = ${companyId}::uuid
    `,
  POS: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(position_code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM positions
      WHERE company_id = ${companyId}::uuid
    `,
  EMP: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(employee_code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM employees
      WHERE company_id = ${companyId}::uuid AND employee_code IS NOT NULL
    `,
  JF: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM job_families
      WHERE company_id = ${companyId}::uuid
    `,
  OL: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM department_organizational_levels
      WHERE company_id = ${companyId}::uuid
    `,
  JL: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM job_levels
      WHERE company_id = ${companyId}::uuid
    `,
  COMP: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(code, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM competencies
      WHERE company_id = ${companyId}::uuid AND code IS NOT NULL
    `,
  PG: (tx, companyId, prefix) =>
    tx.$queryRaw`
      SELECT COALESCE(MAX((regexp_match(measurement_method, ${`^${prefix}-([0-9]+)$`}))[1]::int), 0)::int AS max_num
      FROM performance_goal_definitions
      WHERE company_id = ${companyId}::uuid AND measurement_method IS NOT NULL
    `,
};

const readBaseline = async (tx, companyId, sequenceKey) => {
  const query = baselineQueries[sequenceKey];
  if (!query) {
    return 0;
  }
  const { prefix } = CODE_SEQUENCE_DEFINITIONS[sequenceKey];
  const rows = await query(tx, companyId, prefix);
  const maxNum = rows?.[0]?.max_num;
  return Number(maxNum) || 0;
};

const assertValidGeneratedCode = (code) => {
  if (!FORMATTED_CODE_REGEX.test(code)) {
    throw createError(
      "کد تولیدشده نامعتبر است",
      500,
      "CODE_GENERATION_INVALID",
    );
  }
};

/**
 * تخصیص کد خودکار یکتا در تراکنش فعلی. باید داخل همان tx ایجاد رکورد فراخوانی شود.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} companyId
 * @param {import('../config/code-sequences.js').CodeSequenceKey} sequenceKey
 */
export const allocateCompanyCode = async (tx, companyId, sequenceKey) => {
  const definition = CODE_SEQUENCE_DEFINITIONS[sequenceKey];
  if (!definition) {
    throw createError(
      "نوع شمارنده کد تعریف نشده است",
      500,
      "CODE_SEQUENCE_UNKNOWN",
    );
  }

  const { prefix, padLength } = definition;
  const key = String(sequenceKey);

  const updated = await tx.$queryRaw`
    UPDATE company_code_sequences
    SET last_number = last_number + 1, updated_at = NOW()
    WHERE company_id = ${companyId}::uuid AND sequence_key = ${key}
    RETURNING last_number
  `;

  let lastNumber;

  if (updated.length > 0) {
    lastNumber = Number(updated[0].last_number);
  } else {
    const baseline = await readBaseline(tx, companyId, sequenceKey);
    const inserted = await tx.$queryRaw`
      INSERT INTO company_code_sequences (company_id, sequence_key, last_number, updated_at)
      VALUES (${companyId}::uuid, ${key}, ${baseline + 1}, NOW())
      ON CONFLICT (company_id, sequence_key)
      DO UPDATE SET
        last_number = company_code_sequences.last_number + 1,
        updated_at = NOW()
      RETURNING last_number
    `;
    lastNumber = Number(inserted[0].last_number);
  }

  const code = formatSequentialCode(prefix, lastNumber, padLength);
  assertValidGeneratedCode(code);
  return code;
};