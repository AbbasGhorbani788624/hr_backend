# اعمال Snapshot (Apply) و گردش انتشار / عملیاتی

## تفکیک انتشار و عملیاتی

| گام | API | جداول عملیاتی | اشاره‌گر شرکت |
|-----|-----|----------------|---------------|
| انتشار رسمی | `POST …/publish` | **بدون Apply** | `publishedOrgStructureVersionId` → نسخه جدید؛ قبلی‌ها `SUPERSEDED` |
| عملیاتی‌سازی | `POST …/activate` | **Apply کامل** | `operationalOrgStructureVersionId` + `operationalAppliedAt` |
| بازاعمال | `POST …/activate/reapply` | Apply مجدد همان Snapshot | `operationalAppliedAt` به‌روز؛ همان `operationalOrgStructureVersionId` |

- **`validFrom` مصوبه:** فقط اعتبار رسمی / اطلاعات قراردادی؛ در Apply استفاده نمی‌شود.
- **`operationalAppliedAt`:** زمان ثبت موفقیت Apply عملیاتی (و تاریخ مرجع تاریخچه `OPERATIONAL_ACTIVATION`).
- **تاریخ structural در Apply:** `calendarTodayIso()` در روز activate/reapply (preflight عملیاتی هم با همین تاریخ).

## انتشار (`publishOrgStructureVersion`)

1. مجوز `org_structure.version.publish`
2. تراکنش `Serializable`
3. preflight (`runPublishPreflightForOrgStructureVersion`) — **اجباری**؛ blocking → `409`
4. supersede همهٔ `PUBLISHED` دیگر → `SUPERSEDED` + `validTo`
5. نسخه → `PUBLISHED`؛ `publishedOrgStructureVersionId` به‌روز
6. **بدون** تغییر `operationalOrgStructureVersionId`
7. رکورد `status_history` + audit

انتشار مجدد همان `PUBLISHED` idempotent است (`publishSkipped`).

## عملیاتی‌سازی (`activateOrgStructureVersionOperational`)

- Advisory lock شرکت (`withOrgStructureActivationLock`)
- تراکنش `Serializable`
- preflight تازه با تاریخ امروز → blocking مانع Apply
- `applyOrgStructureSnapshotToLive`
- `operationalOrgStructureVersionId`، `operationalAppliedAt` روی نسخه
- `recordOperationalActivationHistory` (`metadata.kind = OPERATIONAL_ACTIVATION`, `operationType`: INITIAL | SWITCH | ROLLBACK | REAPPLY)

وضعیت نسخه با supersede یا activate به `SUPERSEDED` تغییر **نمی‌کند** (فقط اشاره‌گر عملیاتی عوض می‌شود).

اگر نسخه از قبل عملیاتی باشد → `skipped` / `ALREADY_OPERATIONAL_VERSION`؛ برای بازاعمال از `reapply` استفاده شود.

## شکست بدون نیمه‌کاره

- **Publish:** کل تراکنش rollback؛ Snapshot نسخه و نسخه‌های تاریخی دست‌نخورده.
- **Activate:** callback داخل lock؛ خطای preflight یا Apply → rollback تراکنش؛ `operationalOrgStructureVersionId` و جداول زنده به حالت قبل از تراکنش برمی‌گردند. (پیام خطا ممکن است `ORG_STRUCTURE_ACTIVATION_FAILED` یا `ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED` باشد.)

## Capture روابط (`live-structure-snapshot.capture`)

- از `listOrgStructureSnapshotPositionRelations` — فقط روابط **MANAGERIAL + isPrimary** فعال در `captureAsOfDate`.
- `REPORTING`, `SUPERVISORY`, MANAGERIAL غیر primary: **capture نمی‌شوند**.

## Apply روابط (`org-structure-version-apply-snapshot.service`)

- هنگام بستن روابط عملیاتی که در Snapshot نیستند، فقط روابط **تحت مالکیت Snapshot** (`isOrgStructureSnapshotOwnedPositionRelation`) بسته می‌شوند.
- روابط `REPORTING` / `SUPERVISORY` خارج از مالکیت → **دست‌نخورده** (تست DB: `applyOrgStructureSnapshotToLive does not close REPORTING or SUPERVISORY`).

## نگاشت شناسه

- `entityId` در Snapshot = UUID جدول عملیاتی در زمان ثبت.
- Apply: upsert با همان `id`؛ موجودیت فعال بدون انتساب که در Snapshot نیست → غیرفعال (نه حذف فیزیکی).
- `JobLevel`: سطح خارج از Snapshot حذف/غیرفعال **نمی‌شود** (`deactivate: 0` در applyPlan).

## ترتیب Apply

orgLevels → jobFamilies → jobLevels → jobs → departments (بدون مدیر) → positions + facets → departments.manager → positionRelations (owned only).

## Preflight (سیاست یکپارچه)

موتور: `runOrgStructurePublishPreflight` — برای **publish** (تاریخ مؤثر = `validFrom` تصویب)، **activate** (تاریخ = امروز)، و **restore-preview** (تاریخ = امروز).

| سطح در API انتشار | سطح در restore-preview | معنای典型 |
|-------------------|------------------------|-----------|
| `critical` | `BLOCKING` | مانع publish/activate/از-base |
| `warnings` | `WARNING` | مجاز با هشدار |
| — | `INFORMATION` | فقط بازیابی / اطلاع |

**Blocking (critical):** انتساب PRIMARY فعال به پست/شغل ناموجود یا غیرفعال در Snapshot؛ ظرفیت پست؛ چرخه واحد/مدیریت؛ چند بالادست primary؛ ارجاع شکسته؛ entityId شرکت دیگر.

**Warning:** تغییر واحد پست با انتساب؛ لینک مشتق پست–شغل؛ پست مدیر واحد غیرفعال در Snapshot؛ پست زنده بدون انتساب که پس از انتشار غیرفعال می‌شود.

API:  
`GET …/versions/:versionId/publish-preflight`  
`GET …/versions/:versionId/activate-preflight`

انتساب کارمند و ماژول ارزیابی در Apply **تغییر نمی‌کنند**.

## بازیابی (Restore) و Reapply

- **Restore:** `POST …/from-base/:baseVersionId` — کپی Snapshot به نسخه `PROPOSED` جدید؛ **بدون** لمس عملیاتی. preflight بازیابی؛ BLOCKING → `409 ORG_STRUCTURE_RESTORE_BLOCKED`. جزئیات: [org-structure-restore.md](./org-structure-restore.md).
- **Reapply:** همان نسخه عملیاتی؛ Apply مجدد با تاریخ structural جدید؛ `operationType = REAPPLY` در تاریخچه.

## تاریخچه

- `GET …/versions/:id/status-history` → `{ items }` (شامل `actorName`, انتشار, supersede, عملیاتی‌سازی)
- `GET …/operational-activation-history` → `{ items }` سطح شرکت

## محدودیت‌ها و سیاست تاریخچه (Model A)

- Snapshot **بایگانی کامل بازه‌های گذشته** هر ارتباط نیست — فقط **ساختار موردنظر** در مرجع Capture/پیش‌نویس. **تاریخچه عملیاتی واقعی** در جداول Live باقی می‌ماند؛ جزئیات در [org-structure-snapshot-history-policy.md](./org-structure-snapshot-history-policy.md).
- `positionJobLinks` در Snapshot: پیوندهای **ساختاری** و در Capture ادغام با **مشتق‌شده** از انتساب (as-of). Activate: upsert/بستن فقط برای **جفت‌های موجود در Snapshot**؛ بازهٔ Live همان جفت که در Snapshot نیست ولی در روز activate فعال است → `validTo` = روز قبل از اعمال. جفت‌های **اصلاً در Snapshot نیستند** → Live دست‌نخورده (بازه‌های تاریخی منقضی‌شده معمولاً باقی می‌مانند).
- روابط پست مدیریتی primary: بازه‌های snapshot روی Live کپی می‌شوند؛ بستن یتیم‌های snapshot-owned فعال در روز activate.
- غیرفعال‌سازی پست/واحد دارای انتساب فعال در preflight مسدود است.