import { createError } from "../../errors/error.js";
import { assertMutableEntityProfile } from "../goal-definitions/goal-definition.validation.js";

export const assertCompetencyProfileWritable = assertMutableEntityProfile;

export const assertCompetencySectionDraft = (sections) => {
  const section = sections?.find((item) => item.sectionType === "COMPETENCY");
  if (!section) {
    throw createError(
      "بخش شایستگی برای این پروفایل یافت نشد",
      409,
      "COMPETENCY_SECTION_MISSING",
    );
  }

  if (!["DRAFT", "PENDING_APPROVAL"].includes(section.status)) {
    throw createError(
      "بخش شایستگی فقط در وضعیت پیش‌نویس یا در انتظار تأیید قابل ویرایش است",
      409,
      "COMPETENCY_SECTION_NOT_WRITABLE",
    );
  }
};

export const assertApplyableCompetencyProfile = (profile) => {
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  if (!["DRAFT", "PENDING_APPROVAL"].includes(profile.status)) {
    throw createError(
      "فقط نسخه پیش‌نویس یا در انتظار تأیید قابل اعمال است",
      409,
      "ENTITY_PROFILE_NOT_APPLYABLE",
    );
  }
};