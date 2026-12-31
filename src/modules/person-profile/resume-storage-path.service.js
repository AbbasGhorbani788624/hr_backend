import path from "path";
import { createError } from "../../errors/error.js";

const MAX_SLUG_SEGMENT_LENGTH = 80;

const RESUME_EXTENSION_BY_MIME = {
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    ".docx",
};

export const ALLOWED_RESUME_EXTENSIONS = new Set([
  ".pdf",
  ".doc",
  ".docx",
]);

/**
 * @param {string} input
 */
export const slugifyPathSegment = (input) => {
  if (typeof input !== "string") {
    return "";
  }

  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  return slug.slice(0, MAX_SLUG_SEGMENT_LENGTH);
};

/**
 * @param {string} companyName
 * @param {string} companyId
 */
export const buildCompanyStorageFolderName = (companyName, companyId) => {
  if (typeof companyId !== "string" || !companyId.trim()) {
    throw createError(
      "شناسه شرکت برای ذخیره رزومه نامعتبر است",
      500,
      "RESUME_STORAGE_INVALID_COMPANY",
    );
  }

  const nameSlug = slugifyPathSegment(companyName) || "company";
  return `${nameSlug}-${companyId}`;
};

/**
 * @param {{
 *   firstName?: string | null;
 *   lastName?: string | null;
 *   employeeCode: string;
 * }} params
 */
export const buildEmployeeStorageFolderName = ({
  firstName,
  lastName,
  employeeCode,
}) => {
  const code = typeof employeeCode === "string" ? employeeCode.trim() : "";
  if (!code) {
    throw createError(
      "برای ذخیره رزومه، کد پرسنلی کارمند باید در سیستم ثبت شده باشد",
      400,
      "EMPLOYEE_CODE_REQUIRED_FOR_RESUME",
    );
  }

  const codeSlug = slugifyPathSegment(code) || code.replace(/[^\w.-]+/g, "-");
  const first = typeof firstName === "string" ? firstName.trim() : "";
  const last = typeof lastName === "string" ? lastName.trim() : "";

  if (first && last) {
    const firstSlug = slugifyPathSegment(first);
    const lastSlug = slugifyPathSegment(last);
    if (firstSlug && lastSlug) {
      return `${firstSlug}-${lastSlug}-${codeSlug}`;
    }
  }

  return codeSlug;
};

/**
 * @param {string} ext
 * @param {string} [mimetype]
 */
export const normalizeResumeExtension = (ext, mimetype) => {
  const fromMime =
    typeof mimetype === "string" ? RESUME_EXTENSION_BY_MIME[mimetype] : null;

  let normalized =
    typeof ext === "string" && ext.trim()
      ? ext.trim().toLowerCase()
      : fromMime ?? ".pdf";

  if (!normalized.startsWith(".")) {
    normalized = `.${normalized}`;
  }

  if (!ALLOWED_RESUME_EXTENSIONS.has(normalized)) {
    const error = new Error("پسوند فایل رزومه مجاز نیست");
    error.code = "UNSUPPORTED_RESUME_TYPE";
    throw error;
  }

  return normalized;
};

/**
 * @param {{
 *   companyName: string;
 *   companyId: string;
 *   firstName?: string | null;
 *   lastName?: string | null;
 *   employeeCode: string;
 *   extension: string;
 *   mimetype?: string;
 * }} params
 * @returns {string} relative key under uploads/ using forward slashes
 */
export const buildResumeStorageRelativeKey = (params) => {
  const companyFolder = buildCompanyStorageFolderName(
    params.companyName,
    params.companyId,
  );
  const employeeFolder = buildEmployeeStorageFolderName({
    firstName: params.firstName,
    lastName: params.lastName,
    employeeCode: params.employeeCode,
  });
  const extension = normalizeResumeExtension(
    params.extension,
    params.mimetype,
  );

  return path.posix.join(
    companyFolder,
    "resumes",
    employeeFolder,
    `resume${extension}`,
  );
};

export const buildResumeStorageDirectoryRelativeKey = (relativeFileKey) => {
  const directory = path.posix.dirname(relativeFileKey.replace(/\\/g, "/"));
  if (!directory || directory === ".") {
    throw createError(
      "مسیر ذخیره رزومه نامعتبر است",
      500,
      "RESUME_STORAGE_INVALID_PATH",
    );
  }
  return directory;
};

export const SELF_RESUME_DOWNLOAD_API_PATH =
  "/api/me/profile/person/resume/download";

export const buildEmployeeResumeDownloadApiPath = (companyId, employeeId) =>
  `/api/companies/${companyId}/employees/${employeeId}/person-collections/resume/download`;

/**
 * @param {string | null | undefined} resumeFileKey
 * @param {string} downloadApiPath
 */
export const toResumeFileResponse = (resumeFileKey, downloadApiPath) => {
  if (!resumeFileKey) {
    return null;
  }

  return {
    url: downloadApiPath,
    downloadUrl: downloadApiPath,
  };
};