import { createReadStream } from "fs";
import fs from "fs/promises";
import path from "path";
import { createError } from "../../errors/error.js";
import { assertSafeUploadKey } from "../../utils/fileIntegrity.js";

const ALLOWED_DOWNLOAD_EXT = new Set([".pdf", ".doc", ".docx"]);

const CONTENT_TYPE_BY_EXT = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/**
 * @param {string} filePath
 */
const resolveResumeContentType = (filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  return CONTENT_TYPE_BY_EXT[ext] ?? "application/octet-stream";
};

/**
 * @param {string} filePath
 */
const resolveResumeDownloadFilename = (filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  if (ALLOWED_DOWNLOAD_EXT.has(ext)) {
    return `resume${ext}`;
  }
  return "resume";
};

/**
 * @param {import("fastify").FastifyReply} reply
 * @param {string} resumeFileKey
 */
export const sendResumeFileKeyAsDownload = async (reply, resumeFileKey) => {
  if (!resumeFileKey) {
    throw createError("رزومه‌ای برای این کاربر ثبت نشده است", 404, "RESUME_NOT_FOUND");
  }

  const filePath = assertSafeUploadKey(resumeFileKey);

  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    throw createError("فایل رزومه یافت نشد", 404, "RESUME_FILE_MISSING");
  }

  if (!stat.isFile()) {
    throw createError("فایل رزومه نامعتبر است", 404, "RESUME_FILE_MISSING");
  }

  const contentType = resolveResumeContentType(filePath);
  const filename = resolveResumeDownloadFilename(filePath);

  reply
    .header("Content-Type", contentType)
    .header("Content-Disposition", `inline; filename="${filename}"`)
    .header("Cache-Control", "private, no-store");

  return reply.send(createReadStream(filePath));
};