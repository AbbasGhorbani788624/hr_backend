# گزارش اصلاح RBAC — حذف HR_MANAGER به‌عنوان نقش سیستمی

## ممیزی — محل‌های وابسته به HR_MANAGER (قبل از اصلاح)

| محل | نوع |
|-----|-----|
| `database_constraints.sql` | لیست نقش‌های سیستمی global در trigger و preflight |
| `src/modules/goal-definitions/goal-definition.authorization.js` | `PRIVILEGED_ROLE_CODES`, `isHrManager` |
| `src/modules/departments/department.authorization.js` | `PRIVILEGED_ROLE_CODES` |
| `tests/goal-definition.authorization.test.js` | تست مبتنی بر نقش HR_MANAGER |
| `tests/company-profile.test.js` | کاربر mock با `HR_MANAGER` |
| مستندات Phase 3/5 و `BUSINESS_RULES_PHASE1.md` | اشاره معماری (بدون تغییر اجباری در این PR) |

**Seed:** از قبل `HR_MANAGER` در `seed.js` نبود — فقط `SUPER_ADMIN`, `COMPANY_ADMIN`, `EMPLOYEE`.

## تغییرات پیاده‌سازی‌شده

### Schema / Seed
- بدون تغییر ساختار `Role`/`Permission` (مدل موجود).
- **`seed.js`:** upsert کاتالوگ مجوزها + اتصال همه مجوزهای قابل انتساب به نقش `COMPANY_ADMIN`.
- **Migration `20261203180000_rbac_permissions_hr_manager`:** درج مجوزها، نسبت دادن به `COMPANY_ADMIN`, تبدیل نقش global `HR_MANAGER` به نقش **سفارشی per-company** (بدون حذف انتساب کاربران).

### RBAC
- `src/modules/rbac/permissions.catalog.js` — کاتالوگ و تفکیک assignable.
- `src/modules/rbac/rbac.service.js` — `userHasPermission`, `isCompanyAdmin`, `isSuperAdmin`.
- `src/modules/rbac/role.service.js` + routes — ایجاد نقش سفارشی و انتساب مجوز (فقط `COMPANY_ADMIN`).

### Authorization
- **Goals:** مجوزهای `goals.definitions.*` + scope.company/job/employee به‌جای HR_MANAGER.
- **Departments:** `departments.read|write|manager` + `COMPANY_ADMIN` یا scope.

### SQL
- `assert_role_assignment` / `enforce_role_company_change` / preflight: فقط `SUPER_ADMIN`, `COMPANY_ADMIN`, `EMPLOYEE` به‌عنوان نقش global.

## نقش‌های سیستمی نهایی (global, `company_id` null)

- `SUPER_ADMIN`
- `COMPANY_ADMIN`
- `EMPLOYEE`

`HR_MANAGER` فقط به‌صورت نقش **سفارشی شرکت** (`company_id` + `is_system = false`) مجاز است.

## API جدید

تحت `/api/companies/:companyId` (مدیر شرکت):

- `GET /permissions`
- `GET /roles`
- `POST /roles`
- `PUT /roles/:roleId/permissions`

## تست‌ها

- `tests/rbac.permissions.test.js` (جدید)
- `tests/goal-definition.authorization.test.js` (به‌روز — permission-based)
- `tests/company-profile.test.js` (نقش mock سفارشی)

## Migration

- `prisma/migrations/20261203180000_rbac_permissions_hr_manager/migration.sql` — اعمال‌شده روی DB محلی با `npx prisma migrate deploy`.

**نکته پس از migration:** نقش‌های سفارشی `HR_MANAGER` per-company مجوز ندارند تا زمانی که مدیر شرکت از `PUT /roles/:roleId/permissions` مجوز تخصیص دهد (انتساب کاربران حفظ شده).

## نتیجه تست

```
node --test tests/*.test.js test/*.test.js
# tests 154 | pass 150 | fail 0 | skipped 4
```

اصلاح تکمیلی: `tests/departments.phase5.test.js` — mockهای `rolePermission` برای `userHasPermission`.