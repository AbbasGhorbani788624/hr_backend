import { createError } from "../../errors/error.js";
import { CODE_SEQUENCE_DEFINITIONS } from "../../config/code-sequences.js";
import { formatSequentialCode } from "../../services/company-code-sequence.service.js";

const sequentialSuffixRegex = (prefix) => new RegExp(`^${prefix}-([0-9]+)$`);

/**
 * فقط بر اساس کدهای موجود در Snapshot همین نسخه — بدون خواندن Live یا company_code_sequences.
 */
export const computeNextDraftSequentialCode = (existingCodes, sequenceKey) => {
  const definition = CODE_SEQUENCE_DEFINITIONS[sequenceKey];
  if (!definition) {
    throw createError(
      "نوع شمارنده کد تعریف نشده است",
      500,
      "DRAFT_CODE_SEQUENCE_UNKNOWN",
    );
  }

  const { prefix, padLength } = definition;
  const suffixRe = sequentialSuffixRegex(prefix);
  const normalized = new Set(
    (existingCodes ?? []).filter((code) => code != null && String(code).trim() !== ""),
  );

  let maxSeq = 0;
  for (const code of normalized) {
    const match = String(code).match(suffixRe);
    if (match) {
      maxSeq = Math.max(maxSeq, Number(match[1]) || 0);
    }
  }

  let candidateNum = maxSeq + 1;
  let candidate = formatSequentialCode(prefix, candidateNum, padLength);
  while (normalized.has(candidate)) {
    candidateNum += 1;
    candidate = formatSequentialCode(prefix, candidateNum, padLength);
  }

  return candidate;
};

const SNAPSHOT_CODE_SOURCES = {
  UNIT: {
    loadCodes: (tx, { companyId, versionId }) =>
      tx.orgStructureVersionDepartment.findMany({
        where: { companyId, versionId },
        select: { code: true },
      }).then((rows) => rows.map((row) => row.code)),
  },
  POS: {
    loadCodes: (tx, { companyId, versionId }) =>
      tx.orgStructureVersionPosition.findMany({
        where: { companyId, versionId },
        select: { positionCode: true },
      }).then((rows) => rows.map((row) => row.positionCode)),
  },
  JOB: {
    loadCodes: (tx, { companyId, versionId }) =>
      tx.orgStructureVersionJob.findMany({
        where: { companyId, versionId },
        select: { code: true },
      }).then((rows) => rows.map((row) => row.code)),
  },
  OL: {
    loadCodes: (tx, { companyId, versionId }) =>
      tx.orgStructureVersionOrgLevel.findMany({
        where: { companyId, versionId },
        select: { code: true },
      }).then((rows) => rows.map((row) => row.code)),
  },
};

/**
 * تخصیص کد خودکار فقط در محدوده Snapshot نسخه پیشنهادی.
 * هیچ دسترسی به company_code_sequences یا جداول ساختار عملیاتی ندارد.
 */
export const allocateDraftVersionCode = async (
  tx,
  { companyId, versionId, sequenceKey },
) => {
  if (!versionId || !companyId) {
    throw createError("شناسه نسخه یا شرکت نامعتبر است", 400, "DRAFT_CODE_INVALID_SCOPE");
  }

  const source = SNAPSHOT_CODE_SOURCES[sequenceKey];
  if (!source) {
    throw createError(
      "تخصیص خودکار این نوع کد در پیش‌نویس پشتیبانی نمی‌شود",
      400,
      "DRAFT_CODE_SEQUENCE_UNSUPPORTED",
      { sequenceKey },
    );
  }

  const existingCodes = await source.loadCodes(tx, { companyId, versionId });
  return computeNextDraftSequentialCode(existingCodes, sequenceKey);
};