# Audit: بازگرداندن نسخه تأییدشده برای اصلاح

## محدودیت‌های قبلی

- ویرایش پیش‌نویس فقط در `PROPOSED` (`assertOrgStructureVersionDraftEditable`).
- پس از `approve`، فیلدهای `approvedAt` / `approvedById` / `validFrom` روی ردیف نسخه تنظیم می‌شوند.
- تاریخچه در `org_structure_version_status_history` با `metadata` JSON نگهداری می‌شود.
- `from-base` نسخه **جدید** با `versionNumber` جدید می‌سازد — راه‌حل دستی و گیج‌کننده.

## گزینه‌ها

| | گزینه A: همان نسخه → PROPOSED | گزینه B: نسخه اصلاحی مرتبط |
|--|--|--|
| تعداد نسخه در فهرست | ثابت | +۱ هر اصلاح |
| Snapshot | همان ردیف‌های `org_structure_version_*` | کپی کامل |
| ممیزی | رویداد APPROVED→PROPOSED + `invalidatedApproval` در metadata | رویداد ایجاد + lineage |
| پیچیدگی | پایین | بالا |

## تصمیم

**گزینه A** — بدون migration جدید: همان `versionId` و `versionNumber`؛ تأیید قبلی در تاریخچه و audit حفظ می‌شود؛ فیلدهای تأیید جاری روی ردیف نسخه پاک می‌شوند تا انتشار بدون تأیید مجدد ممکن نباشد.

## API

`POST /companies/:companyId/org-structure/versions/:versionId/return-for-correction`

Body: `{ "correctionReason": string }`

مجوز: همان `ORG_STRUCTURE_VERSION_APPROVE` (`canReturnForCorrection`).