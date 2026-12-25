# اعمال Snapshot نسخه منتشرشده (Apply Snapshot)

## معماری

پس از تصویب (`APPROVED`)، **انتشار رسمی** و **فعال‌سازی عملیاتی** دو گام مجزا هستند:

### انتشار (`publishOrgStructureVersion`)

فقط انتشار رسمی: `PUBLISHED`، `publishedAt`، `published_org_structure_version_id` — **بدون Apply**.

### عملیاتی‌سازی (`POST …/versions/:id/activate`)

توسط مدیر شرکت؛ Advisory lock + تراکنش Serializable:

1. Preflight (تاریخ ساختاری = **امروز**)
2. Apply — `applyOrgStructureSnapshotToLive` با `effectiveFrom` = امروز (مستقل از `validFrom` مصوبه)
3. `operational_org_structure_version_id` و `operationalAppliedAt`
4. تاریخچه append-only در `statusHistory.metadata.kind = OPERATIONAL_ACTIVATION`

نسخه‌های `PUBLISHED` و `SUPERSEDED` مجازند؛ وضعیت نسخه با supersede عملیاتی عوض نمی‌شود.

`POST …/activate/reapply` — بازاعمال Snapshot وقتی همان نسخه عملیاتی است.

`GET …/operational-activation-history` — فهرست تاریخچه عملیاتی‌سازی شرکت.

## نگاشت شناسه (Mapping)

- `entityId` در هر ردیف Snapshot **همان UUID جدول عملیاتی** در زمان ثبت است.
- Apply: اگر ردیف با `id = entityId` و `companyId` وجود داشت → **به‌روزرسانی**؛ وگرنه **ایجاد** با همان UUID.
- نگاشت صریح جداگانه ذخیره نمی‌شود؛ سیاست ثابت: `SNAPSHOT_ENTITY_ID_IS_LIVE_ID`.
- موجودیت‌های عملیاتی **خارج از Snapshot** که انتساب فعال ندارند → **غیرفعال** (نه حذف فیزیکی).
- **`JobLevel`:** بدون فیلد `status`؛ سطح‌های خارج از Snapshot **حذف، غیرفعال یا soft-delete نمی‌شوند** — در دیتابیس می‌مانند (حفظ FK و تاریخچه). فقط سطح‌های داخل Snapshot upsert و sync بازه می‌شوند. Preflight: `jobLevels.deactivate = 0` و `orphanedInDatabase` (اطلاعاتی).

## ترتیب اعمال

1. رده‌های سازمانی (`DepartmentOrganizationalLevel`)
2. دسته شغلی (`JobFamily`) — توپولوژیک
3. سطح شغلی (`JobLevel`)
4. شغل (`Job`) — توپولوژیک
5. واحد (`Department`) — بدون پست مدیر
6. پست (`Position`) + facetها (مسئولیت / اختیار / شرط)
7. واحد — تنظیم `managerPositionId`
8. روابط پست (`PositionRelation`)

هر تغییر ساختاری از `sync*StructureInterval` / `syncPosition*Interval` عبور می‌کند (`validFrom` = تاریخ اثر نسخه).

## Facetهای پست

هر facet در Snapshot شناسه عملیاتی پایدار دارد:

- `responsibilityId` / `authorityId` / `conditionId` (همان `id` جدول `position_*` در زمان capture، از بازه temporal خوانده می‌شود)

**Apply:** تطبیق اصلی با شناسه؛ به‌روزرسانی عنوان/نوع همان ردیف. خارج از Snapshot → مسئولیت/اختیار `INACTIVE` + rollover بازه؛ شرط → بستن بازه (بدون حذف فیزیکی ردیف).

**Snapshot قدیمی بدون شناسه:** fallback کلید ترکیبی؛ اگر بیش از یک تطبیق → خطای `ORG_STRUCTURE_FACET_LEGACY_MATCH_AMBIGUOUS` در preflight/apply.

**Compare:** تغییرات facet بر اساس شناسه (یا کلید برای legacy) در `positionFacets`.

## Preflight

API: `GET /api/company/:companyId/org-structure/versions/:versionId/publish-preflight`

**بحرانی (مانع انتشار):** انتساب فعال به پست/شغل ناموجود یا غیرفعال در Snapshot؛ ظرفیت پست؛ چرخه سلسله‌مراتب؛ ارجاع شکسته در Snapshot؛ `entityId` متعلق به شرکت دیگر.

**هشدار:** تغییر واحد پست با انتساب فعال؛ ناسازگاری پیوند مشتق پست–شغل با Snapshot؛ غیرفعال‌شدن موجودیت‌های بدون انتساب.

انتساب‌های کارمند و ماژول ارزیابی **تغییر نمی‌کنند**.

## بازیابی نسخه قدیمی

مطابق قبل: `from-base` نسخهٔ پیشنهادی جدید می‌سازد؛ پس از تصویب و انتشار، Apply همان Snapshot قدیمی را روی ساختار زنده می‌نشاند. نسخه‌های تاریخی حذف نمی‌شوند.

## Rollback

شکست Apply یا Publish → Rollback کل تراکنش؛ Snapshot نسخه و تاریخچه نسخه‌های قبلی دست‌نخورده می‌ماند.

## محدودیت‌ها

- `positionJobLinks` در Snapshot از انتساب‌ها مشتق شده؛ Apply آن‌ها را مستقیماً نمی‌نویسد — فقط Preflight هشدار می‌دهد.
- غیرفعال‌سازی پست/واحد/شغل دارای انتساب فعال در Preflight **مسدود** است (نه اصلاح خودکار انتساب).
- competency، permission، profile و سایر ماژول‌ها خارج از محدوده Apply هستند.