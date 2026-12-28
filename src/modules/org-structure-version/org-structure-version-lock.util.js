import { createError } from "../../errors/error.js";

const LOCKED_VERSION_STATUSES = new Set([
  "PUBLISHED",
  "SUPERSEDED",
  "ARCHIVED",
]);

/** ویرایش مستقیم Snapshot (Draft) فقط در وضعیت پیشنهادی مجاز است. */
export const ORG_STRUCTURE_VERSION_DRAFT_EDITABLE_STATUS = "PROPOSED";

export const isOrgStructureVersionDraftEditable = (status) =>
  status === ORG_STRUCTURE_VERSION_DRAFT_EDITABLE_STATUS;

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

export const assertOrgStructureVersionDraftEditable = (status) => {
  if (isOrgStructureVersionDraftEditable(status)) {
    return;
  }
  throw createError(
    "ویرایش مستقل نسخه فقط برای نسخه‌های پیشنهادی (PROPOSED) مجاز است. برای تغییر پس از تصویب، از ایجاد نسخه از روی مبنا استفاده کنید.",
    409,
    "ORG_STRUCTURE_VERSION_DRAFT_LOCKED",
    { status },
  );
};

/** @deprecated از assertOrgStructureVersionDraftEditable استفاده کنید */
export const assertOrgStructureVersionSnapshotWritable = (status) => {
  assertOrgStructureVersionDraftEditable(status);
};