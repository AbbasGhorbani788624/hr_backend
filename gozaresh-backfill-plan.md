# طرح ترمیم Structure Intervals (فقط پیش‌نمایش)

**شرکت:** شرکت فناوری راتور (`d59904f7-7abb-482d-907c-a5eecb7bebd1`)  
**تاریخ تولید طرح:** 2026-12-27T08:59:17.878Z  
**وضعیت:** PLAN ONLY — هیچ INSERT/UPDATE اجرا نشده است.

## خلاصه مدیریتی

- **24** واحد ACTIVE و **22** پست ACTIVE بدون interval تاریخی.
- برای هر موجودیت **یک** interval باز (`validTo = null`) پیشنهاد شده که snapshot آن از `departmentIntervalSnapshot` / `positionIntervalSnapshot` گرفته شده است.
- **قابل ترمیم بدون ابهام:** **بله — هر ۴۶ رکورد** (46/۴۶ constructible، 0 خطا، 2 هشدار).

## سیاست تاریخ مؤثر (`validFrom`)

| موضوع | سیاست پیشنهادی |
|--------|----------------|
| منبع | `created_at` ردیف زنده |
| تبدیل در JS | `toDateOnly(createdAt)` → `Date.toISOString().slice(0,10)` (**تقویم UTC**) — `assignment-resolution.js` |
| ذخیره در DB | `parseDate(validFrom)` → `YYYY-MM-DDT00:00:00.000Z` — `utils/dates.js` |
| معادل migration قدیمی | `((created_at AT TIME ZONE 'UTC')::date)` |
| `validTo` | `null` (بازه باز) |
| یکتا بودن تاریخ در راتور | `uniqueValidFromDates`: ["2026-12-26"] |

## کنترل صحت

| کنترل | نتیجه |
|--------|--------|
| یک interval اولیه per entity | ✓ |
| هم‌پوشانی با interval موجود | ✓ |
| سلسله‌مراتب واحد (parentId) | ✓ |
| departmentId پست‌ها | ✓ |
| روابط مدیریتی | Backfill does not modify position_relations; overview uses intervals + listActiveManagerialRelations. (تعداد: 20) |
| پست بدون مدیر | مجاز |

## Idempotency

- Abort entire run if any unexpected interval exists for company (unless dry-run reconcile mode).
- Per entity: if open interval (validTo null) exists with identical snapshot (DEPARTMENT_INTERVAL_KEYS / POSITION_INTERVAL_KEYS), SKIP create.
- Per entity: if open interval exists with different snapshot → STOP with conflict (no silent overwrite).
- Per entity: if closed intervals exist → do not insert duplicate open row without explicit repair policy.

**پیاده‌سازی پیشنهادی:** Use syncDepartmentStructureInterval / syncPositionStructureInterval with effectiveFrom = proposed validFrom inside transaction, OR INSERT only when findOpenInterval returns null.

## ریسک‌ها

1. اجرای seed بدون sync در آینده — ساختار زنده و تاریخی دوباره ناهم‌تراز می‌شوند (interval حذف نمی‌شود، ولی موجودیت **جدید** بدون interval می‌ماند).
2. `asOfDate` overview باید ≥ `validFrom` باشد تا موجودیت دیده شود (برای راتور با `validFrom` از created_at در ۲۰۲۶-۱۲-۲۶، تاریخ ۲۰۲۶-۱۲-۲۷ OK است).
3. INSERT غیر idempotent → overlap per entity.

## اصلاح معماری Seed (پیشنهاد — اجرا نشده)

**مسیر فعلی:** `seed/index.js` — `tx.department.upsert`, `tx.position.upsert`, `tx.department.update` (مدیر واحد) **بدون** `sync*StructureInterval`.

| گزینه | توصیه |
|--------|--------|
| **A. sync بعد از upsert/update در همان tx** | **پیشنهاد اصلی** — `effectiveFrom: toDateOnly(entity.createdAt)` برای اولین sync |
| **B. createDepartment / createPosition** | یکپارچه با API؛ نیاز به actor و تغییر بیشتر seed |
| **C. فقط backfill دستی** | برای dev کافی نیست |

## مراحل اجرا (پس از تأیید شما)

1. Pre-check: interval شرکت = ۰ (یا حالت idempotent).
2. تراکنش: sync یا INSERT مطابق `gozaresh-backfill-plan.json`.
3. `audit-org-structure-intervals.mjs` با `asOfDate` مناسب.
4. PR جدا برای seed + sync.

## جزئیات

همه snapshotها و validationها در `gozaresh-backfill-plan.json` → `records`.
