# نسخه‌بندی رسمی ساختار سازمانی (مرحله ۳)

## اصول معماری

1. **بدون Draft جدا:** ساختار جاری (`departments`, `positions`, `jobs`, …) منبع عملیات سیستم می‌ماند. ثبت نسخه فقط یک **کپی مستقل (Snapshot)** می‌سازد.
2. **Snapshot denormalized:** هر نسخه نام‌ها، عناوین، سلسله‌مراتب و لینک‌های لازم برای نمایش را در جداول خودش نگه می‌دارد؛ `entityId` شناسهٔ موجودیت **در زمان ثبت** است (برای مقایسهٔ آینده)، نه مرجع زنده برای نمایش.
3. **خط سیر (Lineage):** `baseVersionId` امکان ایجاد نسخهٔ جدید از نسخهٔ قدیمی را می‌دهد بدون بازگرداندن ساختار جاری یا حذف نسخهٔ جاری.
4. **دو اشاره‌گر در شرکت:** `published_org_structure_version_id` (آخرین انتشار رسمی) و `operational_org_structure_version_id` (نسخه‌ای که ساختار عملیاتی را تعیین می‌کند). فیلد `currentVersionId` در API برای سازگاری همان عملیاتی است.
5. **فعال‌سازی عملیاتی:** `org_structure_versions.operational_applied_at` — null یعنی منتشرشده ولی هنوز روی جداول زنده Apply نشده (تاریخ اثر آینده).
6. **وضعیت‌ها:** `PROPOSED` → `APPROVED` → `PUBLISHED` / `SUPERSEDED` / `ARCHIVED`. `SUPERSEDED` فقط پس از جایگزینی **عملیاتی** (نه صرفاً انتشار نسخهٔ بعدی با تاریخ اثر آینده).

## مدل داده

### سرآیند: `OrgStructureVersion`

| فیلد | توضیح |
|------|--------|
| `versionNumber` | ترتیب یکتا در شرکت |
| `title`, `description` | عنوان و توضیح نسخه |
| `status` | وضعیت گردش (پیش‌فرض `PROPOSED`) |
| `source` | `LIVE_STRUCTURE` یا `BASE_VERSION` |
| `captureAsOfDate` | تاریخ قطع Snapshot |
| `validFrom` / `validTo` | اعتبار تجاری نسخه (اختیاری تا تصویب) |
| `resolutionReference` | مرجع مصوبه |
| `createdById`, `approvedById`, `approvedAt`, `publishedAt` | متادیتای افراد و زمان‌ها |
| `baseVersionId` | نسخه مبنا |

### محتوای Snapshot (جداول فرزند، `ON DELETE CASCADE` از نسخه)

- `OrgStructureVersionOrgLevel`
- `OrgStructureVersionDepartment`
- `OrgStructureVersionPosition` (+ JSON مسئولیت/اختیار/شرط)
- `OrgStructureVersionPositionRelation`
- `OrgStructureVersionJobFamily` / `JobLevel` / `Job`
- `OrgStructureVersionPositionJobLink` (لینک مشتق پست–شغل در تاریخ ثبت)

## API (Backend)

| متد | مسیر | عمل |
|-----|------|-----|
| GET | `/api/companies/:companyId/org-structure/versions` | فهرست + `operationalVersionId` / `publishedVersionId` / `currentVersionId` |
| GET | `…/versions/:versionId` | متادیتا |
| GET | `…/versions/:versionId/content` | **فقط** جداول Snapshot |
| POST | `…/versions/from-live` | ثبت از ساختار جاری (`title`, اختیاری: `captureAsOfDate`, …) |
| POST | `…/versions/from-base/:baseVersionId` | ثبت از Snapshot نسخهٔ مبنا |

دسترسی: همان `assertDepartmentActor` — خواندن `READ`، ایجاد `WRITE`.

## سرویس‌ها

- `live-structure-snapshot.capture.js` — جمع‌آوری از ساختار جاری با viewهای as-of (مرحله ۱) + تکمیل فیلدهای غیر interval.
- `snapshot-persist.js` — نوشتن `createMany` در تراکنش.
- `org-structure-version.service.js` — create/list/get/content.

## گردش تصویب و انتشار (مرحله ۴)

| گام | وضعیت | API |
|-----|--------|-----|
| ثبت | `PROPOSED` | `POST …/versions/from-live` یا `from-base` |
| تصویب | `APPROVED` | `POST …/versions/:id/approve` — body: `effectiveFrom` (الزامی)، `resolutionReference?`, `approvalNote?` |
| انتشار | `PUBLISHED` | `POST …/versions/:id/publish` — `publishedAt` = زمان سرور؛ `validFrom` از تصویب |

- نسخه جاری قبلی (`PUBLISHED`) → `SUPERSEDED` و `validTo` = `validFrom` نسخه جدید (پایان غیرشامل).
- `companies.current_org_structure_version_id` در انتشار (تراکنش `Serializable`).
- نسخه‌های `PUBLISHED` / `SUPERSEDED` / `ARCHIVED` **قفل** — Snapshot و متادیتا از API تغییر نمی‌یابد.

### مجوزها

- **ثبت:** `departments.write` (یا COMPANY_ADMIN / SUPER_ADMIN)
- **تصویب:** `org_structure.version.approve` یا COMPANY_ADMIN / SUPER_ADMIN
- **انتشار:** `org_structure.version.publish` یا COMPANY_ADMIN / SUPER_ADMIN

تاریخچه وضعیت: `GET …/versions/:id/status-history` + جدول `org_structure_version_status_history` + AuditLog.

## مقایسه نسخه‌ها

`GET …/org-structure/versions/compare` — جزئیات در [org-structure-version-compare.md](./org-structure-version-compare.md).

## محدودیت‌های باقی‌مانده

- Facetهای Snapshot بسیار قدیمی بدون شناسه پایدار: دقت compare محدودتر است.

## استقرار

```bash
cd backend
npx prisma migrate deploy
npx prisma generate
```