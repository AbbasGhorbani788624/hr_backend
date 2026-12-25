# مقایسه دو نسخه ساختار سازمانی (Compare)

## API

`GET /api/companies/:companyId/org-structure/versions/compare?leftVersionId=&rightVersionId=`

- **چپ:** نسخه قدیمی‌تر (مرجع)
- **راست:** نسخه مقصد (جدیدتر)

منبع داده: محتوای Snapshot هر دو نسخه (`getOrgStructureVersionContent`)، نه جداول زنده.

## شکل خروجی (هر موجودیت)

```json
{
  "added": [{ "entityId", "label" }],
  "removed": [{ "entityId", "label" }],
  "changed": [{ "entityId", "label", "fieldChanges": [{ "field", "fieldLabel", "before", "after" }] }],
  "summary": { "added", "removed", "changed" }
}
```

- **removed** یعنی «حذف از Snapshot نسخه مقصد»، نه حذف فیزیکی از دیتابیس.
- تطبیق بر اساس `entityId` (یا جفت `positionEntityId` + `jobEntityId` برای لینک پست–شغل).

## فیلدهای قابل مقایسه

| موجودیت | فیلدها |
|---------|--------|
| **orgLevels** | name, code, rank, isActive, description |
| **departments** | name, code, description, mission, process, supplementaryDescription, status, unitRole, isSalesUnit، والد، رده (organizationalLevelEntityId با نام)، پست مدیر |
| **positions** | title, positionCode, purpose, description, positionType, managementLevel, capacity, isManagerial, status، واحد |
| **positionRelations** | relationType, isPrimary, status, startDate, endDate، والد/فرزند (با عنوان) |
| **jobFamilies** | name, code, description, status، والد |
| **jobLevels** | name, code, rank, description |
| **jobs** | title, code, purpose, supplementaryDescription, qualificationConditions, status، دسته/سطح/شغل والد |
| **positionJobLinks** | validFrom, validTo, employeeCountAtCapture (کلید: position+job) |
| **positionFacets** | مسئولیت/اختیار/شرط per پست؛ تطبیق با شناسه پایدار؛ legacy بدون ID با کلید ترکیبی |

## JobLevel در Apply و Preflight

- **Apply:** فقط upsert + sync بازه برای سطح‌های داخل Snapshot؛ سطح خارج از Snapshot **حذف یا غیرفعال نمی‌شود** (بدون فیلد status).
- **Preflight applyPlan.jobLevels:** `deactivate: 0`؛ `orphanedInDatabase` = تعداد سطح در DB که در Snapshot نیستند (اطلاعاتی)؛ `policyNote` توضیح سیاست.

## محدودیت Snapshot قدیمی

- Facet بدون `responsibilityId` / `authorityId` / `conditionId`: ممکن است added/removed به‌جای field change دیده شود اگر کلید ترکیبی یکتا نباشد.