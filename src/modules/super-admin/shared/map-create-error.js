import { createError } from "../../../errors/error.js";

export const mapCreateError = (error) => {
  if (error.code === "P2002") {
    const target = error.meta?.target;
    const fields = Array.isArray(target)
      ? target
      : typeof target === "string"
        ? [target]
        : [];

    if (fields.some((field) => field.includes("username"))) {
      throw createError(
        "نام کاربری قبلاً ثبت شده است",
        409,
        "USERNAME_ALREADY_EXISTS",
      );
    }

    if (fields.some((field) => field.includes("email"))) {
      throw createError("ایمیل قبلاً ثبت شده است", 409, "EMAIL_ALREADY_EXISTS");
    }

    throw createError("اطلاعات تکراری است", 409, "DUPLICATE_RECORD");
  }

  if (error.code === "P2003") {
    throw createError(
      "اطلاعات ارجاعی انتخاب‌شده معتبر نیست",
      400,
      "INVALID_REFERENCE",
    );
  }

  throw error;
};
