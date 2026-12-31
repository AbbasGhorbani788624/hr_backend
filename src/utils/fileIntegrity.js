import { createHash } from "crypto";
import { createReadStream } from "fs";
import path from "path";

const uploadDir = path.join(process.cwd(), "uploads");

export const getUploadRootDir = () => uploadDir;

/**
 * @param {string} key Relative path under uploads/ (forward slashes).
 * @returns {string} Absolute filesystem path.
 */
export const assertSafeUploadKey = (key) => {
  if (typeof key !== "string" || !key.trim()) {
    throw new Error("Invalid upload key");
  }

  const normalized = key.replace(/\\/g, "/").trim();
  if (normalized.includes("..") || normalized.startsWith("/")) {
    throw new Error("Invalid upload key");
  }

  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) {
    throw new Error("Invalid upload key");
  }

  const absolute = path.resolve(uploadDir, ...segments);
  const root = path.resolve(uploadDir);
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) {
    throw new Error("Invalid upload key");
  }

  return absolute;
};

export const resolveUploadKeyToPath = (key) => assertSafeUploadKey(key);

export const hashFileSha256 = async (filePath) => {
  const hash = createHash("sha256");

  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);

    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolve);
  });

  return hash.digest("hex");
};

export const isPrivateUserMediaKey = (key) =>
  typeof key === "string" && /^users\/[^/]+\/media\//.test(key);
