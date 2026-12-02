import { createHash } from "crypto";
import { createReadStream } from "fs";
import path from "path";

const uploadDir = path.join(process.cwd(), "uploads");

export const resolveUploadKeyToPath = (key) =>
  path.join(uploadDir, ...key.split("/"));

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
