/**
 * Lists resume files on disk that are not referenced by persons.resume_file_key.
 * Does not move or delete anything.
 */
import "dotenv/config";
import fs from "fs/promises";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { getUploadRootDir } from "../src/utils/fileIntegrity.js";

const uploadDir = getUploadRootDir();

const isResumeCandidate = (relativePosix) => {
  if (/^users\/[^/]+\/resume\//.test(relativePosix)) {
    return true;
  }
  if (/^[^/]+\/resumes\/[^/]+\/resume\.[^/]+$/i.test(relativePosix)) {
    return true;
  }
  return false;
};

const collectResumeFiles = async (directory, prefix = "") => {
  /** @type {string[]} */
  const keys = [];
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      return keys;
    }
    throw error;
  }

  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      keys.push(...(await collectResumeFiles(absolute, relative)));
      continue;
    }
    if (entry.isFile()) {
      const posix = relative.split(path.sep).join("/");
      if (isResumeCandidate(posix)) {
        keys.push(posix);
      }
    }
  }

  return keys;
};

const prisma = new PrismaClient();

try {
  const onDisk = await collectResumeFiles(uploadDir);
  const inDbRows = await prisma.person.findMany({
    where: { resumeFileKey: { not: null } },
    select: { id: true, resumeFileKey: true },
  });
  const inDb = new Set(
    inDbRows
      .map((row) => row.resumeFileKey)
      .filter((key) => typeof key === "string"),
  );

  const orphans = onDisk.filter((key) => !inDb.has(key));
  const missingOnDisk = [...inDb].filter((key) => !onDisk.includes(key));

  console.log(JSON.stringify({ onDisk, inDb: [...inDb], orphans, missingOnDisk }, null, 2));
} finally {
  await prisma.$disconnect();
}