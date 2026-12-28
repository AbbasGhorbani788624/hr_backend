# مقایسه دو نسخه ساختار سازمانی (Compare)

## API

`GET /api/companies/:companyId/org-structure/versions/compare?leftVersionId=&rightVersionId=`

- **چپ:** نسخه قدیمی‌تر (مرجع)
- **راست:** نسخه مقصد (جدیدتر)

منبع: `getOrgStructureVersionContent` برای هر دو — **نه** جداول عملیاتی.

## شکل خروجی (هر بخش)

```json
{
  "added": [{ "entityId", "label" }],
  "removed": [{ "entityId", "label" }],
  "changed": [{ "entityId", "label", "fieldChanges": [{ "field", "fieldLabel", "before", "after" }] }],
  "summary": { "added", "removed", "changed" }
}
```

- **removed** = حذف از Snapshot نسخهٔ مقصد، نه حذف فیزیکی DB.
- تطبیق بر اساس `entityId` (یا جفت position+job برای `positionJobLinks`).

## بخش‌ها

`orgLevels`, `departments`, `positions`, `positionRelations`, `jobFamilies`, `jobLevels`, `jobs`, `positionJobLinks`, `positionFacets`.

### فیلدهای نمونه

| موجودیت | فیلدها |
|---------|--------|
| orgLevels | name, code, rank, isActive, description |
| departments | name, code, status, والد، رده، پست مدیر، … |
| positions | title, capacity, status, واحد، … |
| positionRelations | relationType, isPrimary, status, بازه، والد/فرزند |
| jobs / jobFamilies / jobLevels | مطابق snapshot |
| positionJobLinks | validFrom, validTo, employeeCountAtCapture |
| positionFacets | مسئولیت/اختیار/شرط per پست (شناسه پایدار یا کلید legacy) |

## روابط در Compare در برابر Capture

Compare هر ردیح `positionRelations` موجود در **Snapshot** را مقایسه می‌کند (معمولاً فقط MANAGERIAL primary که در capture آمده). روابط عملیاتی `REPORTING`/`SUPERVISORY` در Snapshot نیستند → در compare نسخه‌ای ظاهر نمی‌شوند مگر در Snapshot قدیمی دستی ذخیره شده باشند.

## JobLevel و Apply (مرجع)

- Apply: سطح خارج از Snapshot orphan می‌ماند.
- Preflight `applyPlan.jobLevels`: `deactivate: 0`, `orphanedInDatabase` اطلاعاتی.

## مقایسهٔ مقادیر (`valuesEqual`)

برای فیلدهای عددی در compare از گزینه `{ numeric: true }` پشتیبانی می‌شود (عدد و رشتهٔ عددی معادل).

## محدودیت Snapshot قدیمی

Facet بدون `responsibilityId` / `authorityId` / `conditionId`: ممکن است added/removed به‌جای field change دیده شود اگر کلید ترکیبی یکتا نباشد.