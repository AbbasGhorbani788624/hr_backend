# نسخه‌بندی رسمی ساختار سازمانی

## اصول معماری

1. **بدون Draft جدا:** جداول عملیاتی (`departments`, `positions`, `jobs`, …) منبع روزمره سیستم می‌مانند. ثبت نسخه فقط **Snapshot مستقل** در `org_structure_version_*` می‌سازد.
2. **Snapshot denormalized:** هر نسخه نام‌ها، عناوین، سلسله‌مراتب و لینک‌های لازم را نگه می‌دارد. `entityId` شناسهٔ موجودیت **در زمان ثبت** است (برای compare/apply)، نه join زنده برای UI.
3. **Lineage:** `baseVersionId` ایجاد نسخه از نسخهٔ قدیمی (`BASE_VERSION`) بدون بازگردانی عملیاتی یا حذف نسخه‌های تاریخی.
4. **اشاره‌گرهای شرکت (Prisma / DB):**
   - `publishedOrgStructureVersionId` → آخرین نسخه **رسمی** منتشرشده (`PUBLISHED` که اشاره‌گر است).
   - `operationalOrgStructureVersionId` → نسخه‌ای که با **activate** روی ساختار عملیاتی نشسته است.
   - ستون `current_org_structure_version_id` **حذف شده** (مهاجرت `20261225180000`). در API فهرست، `currentVersionId` فقط **alias** همان `operationalVersionId` است (سازگاری UI).
5. **تاریخ‌ها (مهم):**
   - `validFrom` / `validTo` — **اعتبار رسمی مصوبه** (`validFrom` در approve؛ `validTo` پایان **غیرشامل** هنگام `SUPERSEDED` = `validFrom` نسخهٔ جایگزین).
   - `publishedAt` — زمان انتشار رسمی.
   - `operationalAppliedAt` — زمان **اجرای واقعی** Apply روی جداول عملیاتی (در `activate` / `reapply`)؛ **مستقل** از `validFrom`.
   - تاریخ بازهٔ structural در Apply/activate = **امروز** (روز عملیاتی‌سازی)، نه `validFrom` مصوبه.
   - **Policy A (Phase 8A) — فعال‌سازی فوری:**
     - `validFrom` = تاریخ **مصوبه/decree** (می‌تواند در گذشته باشد؛ **نمی‌تواند بعد از امروز** — تقویم `Asia/Tehran`).
     - Apply روی Live فقط در **عملیاتی‌سازی موفق** با **روز جاری**؛ `validFrom` هرگز به بازهٔ structural Live پاس داده نمی‌شود.
     - انتشار رسمی Live را تغییر نمی‌دهد.
     - `GET …/draft/validation` — تاریخ مرجع پیش‌نویس: `?effectiveFrom` → `validFrom` → `captureAsOfDate` (بدون پیش‌فرض خاموش به امروز).
     - `GET …/publish-preflight` و `GET …/activate-preflight` — هر دو برنامهٔ اعمال/مسدودیت را با **روز جاری** محاسبه می‌کنند؛ `decreeValidFrom` / `effectiveDatePolicy.decreeValidFrom` تاریخ مصوبه را جدا نشان می‌دهد.
     - خطای آینده: `409 ORG_STRUCTURE_VERSION_VALID_FROM_IN_FUTURE` در تصویب، پیش‌پرواز انتشار/عملیاتی‌سازی، انتشار و عملیاتی‌سازی.
6. **وضعیت‌ها:** `PROPOSED` → `APPROVED` → `PUBLISHED`؛ با انتشار نسخه رسمی جدید، سایر `PUBLISHED` قبلی → `SUPERSEDED` (بدون تغییر عملیاتی تا `activate`).
7. **Capture روابط پست:** فقط `MANAGERIAL` + `isPrimary` (خط چارت رسمی). `REPORTING` / `SUPERVISORY` / MANAGERIAL غیر primary در Snapshot نیستند — جزئیات در [org-structure-apply-snapshot.md](./org-structure-apply-snapshot.md).

## سیاست تاریخچه Snapshot (Model A — تأیید Phase 9)

**دو مفهوم را با هم اشتباه نگیرید:**

| مفهوم | معنی | منبع در سیستم |
|--------|------|----------------|
| **تاریخچه عملیات واقعی** | چه ارتباطات/بازه‌هایی در گذشته واقعاً در ساختار عملیاتی وجود داشته‌اند؟ | جداول **Live** + بازه‌های SCD2 (`*_structure_interval`, `position_relations`, `position_job_requirements`, …) و نمای **as-of** |
| **نسخه ساختار سازمانی** | در زمان انتشار این نسخه، **ساختار موردنظر** سازمان چه بوده است؟ | Snapshot **مستقل و غیرقابل‌تغییر** در `org_structure_version_*` پس از publish |

**Snapshot تاریخچه کامل سازمان نیست.** یک نسخه تصویر **ساختار موردنظر** در یک **نقطه مرجع زمانی** است:

- **`captureAsOfDate`** — تاریخ مرجع هنگام ثبت از Live یا blank.
- **پیش‌نویس** — ویرایش همان تصویر موردنظر (نه بایگانی تمام بازه‌های منقضی‌شده).
- **انتشار** — قفل شدن Snapshot؛ هیچ تغییر بعدی روی Live محتوای نسخه‌های منتشرشده قبلی را عوض **نمی‌کند**.
- **عملیاتی‌سازی** — هم‌راستاسازی Live با Snapshot تأییدشده از **روز موفقیت activate** (Policy A).

**در Capture از Live (Model A) معمولاً وارد Snapshot می‌شود:**

- واحدها / پست‌ها / مشاغل و ویژگی‌هایشان **نمای as-of** در `captureAsOfDate`.
- روابط مدیریتی primary **فعال** در همان تاریخ (`includeHistory: false`).
- پیوندهای پست–شغل **معتبر در همان تاریخ** (ساختاری + در صورت نیاز مشتق از انتساب در همان as-of).

**عمداً وارد Snapshot نمی‌شود (طراحی فعلی):**

- بازه‌های منقضی‌شدهٔ ارتباط پست–شغل یا رابطه مدیریتی که در تاریخ Capture دیگر فعال نبودند.
- آرشیو کامل تمام بازه‌های گذشتهٔ هر جفت — آن‌ها در **Live** می‌مانند مگر activate عمداً بازهٔ فعال را ببندد.

**بازسازی گذشته:**

- **تصمیم / نسخه رسمی:** محتوای یک نسخه `PUBLISHED` + `validFrom` مصوبه + `captureAsOfDate`.
- **وضعیت عملیاتی واقعی در تاریخ D:** Live و سرویس‌های temporal (خارج از محتوای Snapshot به‌تنهایی).

سند کامل: [org-structure-snapshot-history-policy.md](./org-structure-snapshot-history-policy.md). Model B (Snapshot پر از تمام بازه‌های تاریخی) **خارج از محدوده فعلی** است.

## مدل داده

### `OrgStructureVersion`

| فیلد | توضیح |
|------|--------|
| `versionNumber` | ترتیب یکتا در شرکت |
| `status` | `PROPOSED` \| `APPROVED` \| `PUBLISHED` \| `SUPERSEDED` \| `ARCHIVED` |
| `source` | `LIVE_STRUCTURE` \| `BASE_VERSION` |
| `captureAsOfDate` | تاریخ قطع Snapshot |
| `validFrom` / `validTo` | اعتبار رسمی (نه تاریخ Apply) |
| `publishedAt` | انتشار رسمی |
| `operationalAppliedAt` | آخرین زمان Apply موفق به‌عنوان عملیاتی |
| `baseVersionId` | نسخه مبنا (بازیابی / branch) |

محتوای Snapshot: `OrgStructureVersionOrgLevel`, `Department`, `Position` (+ JSON facet), `PositionRelation`, `JobFamily` / `JobLevel` / `Job`, `PositionJobLink`.

## API (زیر `/api/companies/:companyId`)

| متد | مسیر | عمل |
|-----|------|-----|
| GET | `org-structure/versions` | فهرست + `operationalVersionId`, `publishedVersionId`, `currentVersionId` (= عملیاتی) |
| GET | `org-structure/versions/workflow-capabilities` | `canCreate` / `canApprove` / `canPublish` / `canActivate` |
| GET | `…/versions/:id` | متادیتا |
| GET | `…/versions/:id/content` | Snapshot فقط‌خواندنی |
| GET | `…/versions/:id/status-history` | `{ items: [...] }` + `actorName` |
| GET | `org-structure/operational-activation-history` | `{ items: [...] }` شرکت |
| POST | `…/versions/from-live` | `PROPOSED` از ساختار جاری |
| POST | `…/versions/from-blank` | `PROPOSED` با Snapshot خالی (`BLANK`) |
| POST | `…/versions/from-base/:baseVersionId` | `PROPOSED` از Snapshot مبنا — [بازیابی](./org-structure-restore.md) |
| GET | `…/versions/:id/draft/validation` | اعتبارسنجی پیش‌نویس (Live → warning) |
| GET/PATCH/DELETE | `…/versions/:id/draft/*` | CRUD واحد/پست/روابط/مشاغل روی Snapshot |
| PATCH | `…/versions/:id/meta` | عنوان/توضیح (فقط `PROPOSED`) |
| DELETE | `…/versions/:id` | حذف نسخه `PROPOSED` |
| POST | `…/versions/:id/approve` | `APPROVED` + `validFrom` |
| POST | `…/versions/:id/publish` | `PUBLISHED` + supersede + preflight سرور |
| POST | `…/versions/:id/activate` | Apply عملیاتی |
| POST | `…/versions/:id/activate/reapply` | بازاعمال همان نسخه عملیاتی |
| GET | `…/versions/:id/publish-preflight` | پیش‌پرواز انتشار |
| GET | `…/versions/:id/activate-preflight` | پیش‌پرواز عملیاتی‌سازی (تاریخ ساختاری = امروز) |
| GET | `…/versions/:id/restore-preview` | preflight بازیابی (BLOCKING/WARNING/INFORMATION) |
| GET | `…/versions/compare` | مقایسه دو Snapshot — [compare.md](./org-structure-version-compare.md) |

## مجوزها (Backend اجباری؛ UI از `workflow-capabilities`)

| عمل | مجوز / نقش |
|-----|------------|
| خواندن فهرست/محتوا/تاریخچه | `departments.read` (assertDepartmentActor READ) |
| ثبت نسخه (`from-live` / `from-base`) | `departments.write` |
| تصویب | `org_structure.version.approve` یا COMPANY_ADMIN / SUPER_ADMIN |
| انتشار و عملیاتی‌سازی | `org_structure.version.publish` یا COMPANY_ADMIN / SUPER_ADMIN |

## انتشار و SUPERSEDED

در تراکنش `Serializable` هنگام `publish`:

1. `runPublishPreflightForOrgStructureVersion` — در صورت blocking → `409 ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED`
2. `supersedePriorPublishedOrgStructureVersions` — هر `PUBLISHED` دیگر → `SUPERSEDED` + `validTo` = `validFrom` نسخهٔ جدید (انتهای غیرشامل)
3. نسخهٔ جاری → `PUBLISHED`؛ `publishedOrgStructureVersionId` به‌روز
4. **`operationalOrgStructureVersionId` در publish تغییر نمی‌کند**

نسخه `SUPERSEDED` می‌تواند تا زمان `activate` نسخهٔ جدید همچنان **عملیاتی** بماند. انتشار مجدد `SUPERSEDED` ممنوع؛ `activate` / `reapply` روی `PUBLISHED` و `SUPERSEDED` مجاز است.

مهاجرت backfill چند `PUBLISHED` قدیمی: `20261227103000_org_structure_version_supersede_backfill`.

## تاریخچه

- جدول `org_structure_version_status_history` — هر تغییر وضعیت + متادیتا (انتشار، supersede، `metadata.kind = OPERATIONAL_ACTIVATION` برای activate/reapply).
- AuditLog ساختار (`auditOrgStructureLifecycle`).
- Snapshotهای نسخه‌های قدیمی **حذف نمی‌شوند** (CASCADE فقط با حذف خود نسخه).

## سرویس‌های کلیدی

- `live-structure-snapshot.capture.js` — Capture از as-of views
- `snapshot-persist.js` — persist در تراکنش
- `org-structure-version-workflow.service.js` — approve / publish
- `org-structure-version-supersede.service.js` — SUPERSEDED
- `org-structure-version-restore-conflicts.service.js` — preflight بازیابی
- `org-structure-version-activate.service.js` — activate / reapply

## طراحی مستقل پیش‌نویس (PROPOSED)

- ویرایش مستقیم Snapshot **فقط** برای `PROPOSED` (`ORG_STRUCTURE_VERSION_DRAFT_LOCKED` برای سایر وضعیت‌ها).
- ایجاد: `POST …/from-live` | `from-base` | `from-blank` (`source=BLANK`).
- CRUD Snapshot: مسیرهای `…/versions/:versionId/draft/*` (واحد، پست، روابط MANAGERIAL primary، مشاغل).
- اعتبارسنجی: `GET …/draft/validation` — وابستگی‌های Live به‌صورت WARNING؛ عملیاتی‌سازی همچنان با preflight موجود BLOCK می‌شود.
- روابط REPORTING در Snapshot پشتیبانی نمی‌شوند (همان سیاست capture).
- **مشاغل در Draft (v1):** ایجاد خانواده/رده/شغل + حذف با کنترل ارجاع + پیوند پست–شغل (upsert/delete). **ویرایش (PATCH)** شغل/خانواده/رده عمداً پشتیبانی نمی‌شود — اصلاح از طریق حذف و ایجاد مجدد یا از مبنا/live مجدد. اعتبارسنجی والد شغل و خانواده فقط داخل همان نسخه؛ چرخه سلسله‌مراتبی و شکست ارجاع در preflight مسدود می‌شود.

## محدودیت‌ها

- Facetهای بسیار قدیمی بدون شناسه پایدار: دقت compare محدودتر.
- تا اجرای مهاجرت enum، `from-blank` نیاز به مقدار `BLANK` در پایگاه دارد.

## استقرار

```bash
cd backend
npx prisma migrate deploy
npx prisma generate
```