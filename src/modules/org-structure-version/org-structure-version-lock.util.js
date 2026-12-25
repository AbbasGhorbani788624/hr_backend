import { createError } from "../../errors/error.js";

const LOCKED_VERSION_STATUSES = new Set([
  "PUBLISHED",
  "SUPERSEDED",
  "ARCHIVED",
]);

export const isOrgStructureVersionLocked = (status) =>
  LOCKED_VERSION_STATUSES.has(status);

export const assertOrgStructureVersionNotLocked = (version, actionLabel) => {
  if (!isOrgStructureVersionLocked(version.status)) {
    return;
  }
  throw createError(
    `نسخه منتشرشده قابل ${actionLabel} نیست`,
    409,
    "ORG_STRUCTURE_VERSION_LOCKED",
    { status: version.status, versionId: version.id },
  );
};

export const assertOrgStructureVersionSnapshotWritable = (status) => {
  if (isOrgStructureVersionLocked(status)) {
    throw createError(
      "Snapshot نسخه منتشرشده قابل تغییر نیست",
      409,
      "ORG_STRUCTURE_VERSION_SNAPSHOT_LOCKED",
    );
  }
};