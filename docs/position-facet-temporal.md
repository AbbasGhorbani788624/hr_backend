# تاریخچه زمانی facetهای پست (مسئولیت، اختیار، شرط احراز)

## مدل

- جداول جاری: `position_responsibilities`, `position_authorities`, `position_conditions` (منبع عملیات)
- بازه‌های SCD Type 2: `position_*_intervals` با `validFrom` / `validTo` / `recordedAt`
- کلید lineage هر facet: `responsibilityId`, `authorityId`, `conditionId` (همان `id` ردیف جاری)

## API (زیر `/api/company/positions/:id`)

| موجودیت | خواندن | ایجاد | ویرایش | حذف / غیرفعال |
|---------|--------|--------|--------|----------------|
| مسئولیت | GET `.../responsibilities` | POST | PATCH (`facetEffectiveFrom?`) | PATCH با `status: INACTIVE` |
| اختیار | GET `.../authorities` | POST | PATCH | PATCH با `status: INACTIVE` |
| شرط | GET `.../conditions` | POST | PATCH | DELETE (بستن بازه + حذف ردیف) |

پارامتر اختیاری `facetEffectiveFrom` (تاریخ) تاریخ اثر تغییر ساختاری را مشخص می‌کند؛ در غیر این صورت «امروز» استفاده می‌شود.

## سرویس بازه

`position-facet-intervals.service.js` — `syncPosition*Interval` از `rolloverInterval` مشترک استفاده می‌کند:
- ویرایش بدون تغییر مؤثر → بازه باز دست‌نخورده
- تغییر مؤثر → بستن بازه قبلی با `validTo = effectiveFrom` و بازه جدید
- غیرفعال‌سازی → `status: INACTIVE` در snapshot بازه

`seedPositionFacetIntervals` فقط برای facetهایی که **هیچ** بازه‌ای ندارند یک بازه اولیه می‌سازد (پس از ایجاد پست یا migration).

## As-Of و Snapshot

- `buildPositionsAsOfView` → `responsibilitiesOnDate`, `authoritiesOnDate`, `conditionsOnDate`
- `captureLiveOrgStructureSnapshot` → facetها از `listCompanyPositionFacetsOnDate` در `captureAsOfDate` (نه `ACTIVE` جاری)

## محدودیت دادهٔ تاریخی

Migration `20261225160000_position_facet_interval_fields`:
- بازه‌های قبلی از migration `20261225120000` با `valid_from = CURRENT_DATE` یا تاریخ پست backfill شده‌اند؛ **تاریخ واقعی ویرایش‌های قبل از این قابلیت بازیابی نمی‌شود**.
- ردیف‌های gap-fill برای facetهای بدون بازه از `positions.created_at` به‌عنوان `valid_from` تقریبی استفاده می‌کنند.
- از این تاریخ به بعد، هر تغییر از API با `rolloverInterval` تاریخچه واقعی می‌سازد.