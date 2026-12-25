//storage
import fs from "fs/promises";
import { createWriteStream } from "fs";
import path from "path";
import crypto from "crypto";
import { pipeline } from "stream/promises";

const uploadDir = path.join(process.cwd(), "uploads");

const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_VIDEO_SIZE = 30 * 1024 * 1024; // 30MB

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
];
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

export { ALLOWED_IMAGE_TYPES, ALLOWED_VIDEO_TYPES };

export const ALLOWED_RESUME_MIME_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

const getFileType = (mimeType) => {
  if (ALLOWED_IMAGE_TYPES.includes(mimeType)) {
    return "image";
  }

  if (ALLOWED_VIDEO_TYPES.includes(mimeType)) {
    return "video";
  }

  return null;
};

const getMaxFileSize = (fileType) => {
  if (fileType === "image") {
    return MAX_IMAGE_SIZE;
  }

  if (fileType === "video") {
    return MAX_VIDEO_SIZE;
  }

  return 0;
};

export const classifyUploadMimeType = getFileType;

const getStorageDirectory = ({ type, userId, listingId }) => {
  switch (type) {
    case "avatar":
      if (!userId) {
        throw new Error("userId is required for avatar");
      }

      return path.join(uploadDir, "users", userId, "avatar");

    case "listing-image":
      if (!listingId) {
        throw new Error("listingId is required for listing image");
      }

      return path.join(uploadDir, "listings", listingId, "images");

    case "listing-video":
      if (!listingId) {
        throw new Error("listingId is required for listing video");
      }

      return path.join(uploadDir, "listings", listingId, "videos");

    case "user-media":
      if (!userId) {
        throw new Error("userId is required for user media");
      }

      return path.join(uploadDir, "users", userId, "media");

    default:
      throw new Error(`Invalid upload type: ${type}`);
  }
};

export const saveUploadFile = async (file, { type, userId, listingId }) => {
  const fileType = getFileType(file.mimetype);

  if (!fileType) {
    throw new Error(`Unsupported file type: ${file.mimetype}`);
  }

  // Avatar must be an image
  if (type === "avatar" && fileType !== "image") {
    throw new Error("Avatar must be an image");
  }

  // Listing image must be an image
  if (type === "listing-image" && fileType !== "image") {
    throw new Error("Listing image must be an image");
  }

  // Listing video must be a video
  if (type === "listing-video" && fileType !== "video") {
    throw new Error("Listing video must be a video");
  }

  const maxSize = getMaxFileSize(fileType);

  const directory = getStorageDirectory({
    type,
    userId,
    listingId,
  });

  await fs.mkdir(directory, {
    recursive: true,
  });

  const ext = path.extname(file.filename).toLowerCase();

  const filename = `${crypto.randomUUID()}${ext}`;

  const filepath = path.join(directory, filename);

  let totalSize = 0;

  const sizeLimitStream = async function* () {
    for await (const chunk of file.file) {
      totalSize += chunk.length;

      if (totalSize > maxSize) {
        const error = new Error(
          `${fileType} file size must not exceed ${maxSize / 1024 / 1024}MB`,
        );

        error.code = "FILE_TOO_LARGE";

        throw error;
      }

      yield chunk;
    }
  };

  try {
    await pipeline(sizeLimitStream(), createWriteStream(filepath));
  } catch (error) {
    // Delete incomplete file
    await fs.rm(filepath, {
      force: true,
    });

    throw error;
  }

  // multipart itself may have stopped the stream
  // because the global 50MB limit was exceeded.
  if (file.file.truncated) {
    await fs.rm(filepath, {
      force: true,
    });

    const error = new Error("File size exceeds the maximum allowed size");

    error.code = "FILE_TOO_LARGE";

    throw error;
  }

  const key = path.relative(uploadDir, filepath).split(path.sep).join("/");

  const contentSha256 = crypto
    .createHash("sha256")
    .update(await fs.readFile(filepath))
    .digest("hex");

  const getMediaType = (fileType) => {
    if (fileType === "image") {
      return "IMAGE";
    }

    if (fileType === "video") {
      return "VIDEO";
    }

    throw new Error("Invalid media type");
  };

  return {
    filename,
    key,
    bucket: "local",
    path: filepath,
    url: `/uploads/${key}`,
    size: totalSize,
    mimeType: file.mimetype,
    type: getMediaType(fileType),
    contentSha256,
    originalFilename: file.filename ?? filename,
  };
};

export const saveUploadBuffer = async (
  buffer,
  { mimetype, filename, type, userId, listingId },
) => {
  const fileType = getFileType(mimetype);

  if (!fileType) {
    throw new Error(`Unsupported file type: ${mimetype}`);
  }

  if (type === "avatar" && fileType !== "image") {
    throw new Error("Avatar must be an image");
  }

  if (type === "listing-image" && fileType !== "image") {
    throw new Error("Listing image must be an image");
  }

  if (type === "listing-video" && fileType !== "video") {
    throw new Error("Listing video must be a video");
  }

  const maxSize = getMaxFileSize(fileType);

  if (buffer.length > maxSize) {
    const error = new Error(
      `${fileType} file size must not exceed ${maxSize / 1024 / 1024}MB`,
    );

    error.code = "FILE_TOO_LARGE";

    throw error;
  }

  const directory = getStorageDirectory({
    type,
    userId,
    listingId,
  });

  await fs.mkdir(directory, {
    recursive: true,
  });

  const ext = path.extname(filename || "").toLowerCase();
  const savedFilename = `${crypto.randomUUID()}${ext}`;
  const filepath = path.join(directory, savedFilename);

  await fs.writeFile(filepath, buffer);

  const key = path.relative(uploadDir, filepath).split(path.sep).join("/");

  const getMediaType = (kind) => {
    if (kind === "image") {
      return "IMAGE";
    }

    if (kind === "video") {
      return "VIDEO";
    }

    throw new Error("Invalid media type");
  };

  return {
    filename: savedFilename,
    key,
    bucket: "local",
    path: filepath,
    url: `/uploads/${key}`,
    size: buffer.length,
    mimeType: mimetype,
    type: getMediaType(fileType),
  };
};

export const deleteUploadByKey = async (key) => {
  if (!key) {
    return;
  }
  const filepath = path.join(uploadDir, ...key.split("/"));
  await fs.rm(filepath, { force: true });
};

export const savePersonResumeFile = async (file, { userId }) => {
  if (!userId) {
    throw new Error("userId is required for resume upload");
  }
  if (!ALLOWED_RESUME_MIME_TYPES.includes(file.mimetype)) {
    const error = new Error(
      "فقط فایل PDF یا Word برای رزومه مجاز است",
    );
    error.code = "UNSUPPORTED_RESUME_TYPE";
    throw error;
  }

  const directory = path.join(uploadDir, "users", userId, "resume");
  await fs.mkdir(directory, { recursive: true });

  const ext = path.extname(file.filename || "").toLowerCase() || ".pdf";
  const filename = `${crypto.randomUUID()}${ext}`;
  const filepath = path.join(directory, filename);

  let totalSize = 0;
  const sizeLimitStream = async function* () {
    for await (const chunk of file.file) {
      totalSize += chunk.length;
      if (totalSize > MAX_RESUME_BYTES) {
        const error = new Error("حجم رزومه نباید بیشتر از ۵ مگابایت باشد");
        error.code = "FILE_TOO_LARGE";
        throw error;
      }
      yield chunk;
    }
  };

  try {
    await pipeline(sizeLimitStream(), createWriteStream(filepath));
  } catch (error) {
    await fs.rm(filepath, { force: true });
    throw error;
  }

  if (file.file.truncated) {
    await fs.rm(filepath, { force: true });
    const error = new Error("حجم رزومه نباید بیشتر از ۵ مگابایت باشد");
    error.code = "FILE_TOO_LARGE";
    throw error;
  }

  const key = path.relative(uploadDir, filepath).split(path.sep).join("/");
  return {
    key,
    url: `/uploads/${key}`,
    size: totalSize,
    mimeType: file.mimetype,
    originalFilename: file.filename ?? filename,
  };
};
