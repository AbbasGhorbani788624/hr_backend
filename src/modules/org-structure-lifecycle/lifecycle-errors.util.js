import { createError } from "../../errors/error.js";

export const listBlockers = (entries) =>
  entries
    .filter((item) => (item.count ?? 0) > 0)
    .map(({ key, count, label }) => ({ key, count, label }));

export const throwLifecycleBlockers = (
  blockers,
  {
    entityLabel,
    code,
    deactivateHint = true,
  },
) => {
  if (blockers.length === 0) {
    return;
  }
  const summary = blockers.map((item) => `${item.label} (${item.count})`).join("، ");
  const hint = deactivateHint
    ? " برای خروج از ساختار فعال از «غیرفعال‌سازی» استفاده کنید."
    : "";
  throw createError(
    `${entityLabel}: عملیات به‌خاطر وابستگی ممکن نیست — ${summary}.${hint}`,
    409,
    code,
    { blockers },
  );
};

export const throwStructuralHistoryBlocksHardDelete = (entityLabel, code = "STRUCTURAL_HISTORY_BLOCKS_HARD_DELETE") => {
  throw createError(
    `${entityLabel} در تاریخچهٔ ساختاری ثبت شده و حذف دائمی آن مجاز نیست. از غیرفعال‌سازی استفاده کنید.`,
    409,
    code,
  );
};