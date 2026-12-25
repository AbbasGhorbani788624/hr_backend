/**
 * @deprecated از allocateCompanyCode در services/company-code-sequence.service.js استفاده کنید.
 * این تابع فقط برای سازگاری با ابزارهای قدیمی نگه داشته شده و در مسیرهای جدید فراخوانی نشود.
 */
import { randomUUID } from "node:crypto";

const CODE_MAX_LENGTH = 50;

export const generateTitleCode = (prefix, title) => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
  const prefixText = `${prefix}-`;
  const maximumSlugLength = CODE_MAX_LENGTH - prefixText.length - suffix.length - 1;
  const slug = title
    .normalize("NFKC")
    .match(/[\p{L}\p{N}]+/gu)
    ?.join("-")
    .slice(0, maximumSlugLength)
    .replace(/-+$/u, "");

  return `${prefixText}${slug || "ITEM"}-${suffix}`;
};