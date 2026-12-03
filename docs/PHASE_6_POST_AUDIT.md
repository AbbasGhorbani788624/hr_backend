# Phase 6 — Post-Implementation Audit

**Scope:** `ProfileResolutionService` / `GET .../profile-resolution`  
**References:** `text.txt` §388–446, `BUSINESS_RULES_PHASE1.md` §3–5, `docs/PHASE_6_CHANGE_REPORT.md`.

---

## Executive verdict

| Question | Answer |
|----------|--------|
| **آیا Phase 6 برای شروع Phase 7 آماده است؟** | **بله (GO).** اصلاحات Warning Resolution (تاریخ‌مندی `EntityProfile`، نام `relationshipType`، تست HTTP، سیاست Snapshot برای Position–Job) اعمال شد. موارد باقی‌مانده در جدول §Warning disposition مشخص شده‌اند. |

---

## Warning disposition (Phase 6 Warning Resolution)

| Warning (audit اولیه) | وضعیت | توضیح |
|------------------------|--------|--------|
| EntityProfile / goals بر اساس `asOfDate` تاریخی نبودند | **RESOLVED** | `entity-profile-effective.js` + `loadProfilesEffectiveOnDate`; انتخاب نسخه among `ACTIVE`/`SUPERSEDED` با `effectiveFrom`/`effectiveTo` و `activatedAt`. اهداف/شایستگی از `profileId` نسخهٔ منتخب بارگیری می‌شوند. |
| `effectiveFrom` / `effectiveTo` نادیده بودند | **RESOLVED** | فقط روی `EntityProfile` (per schema); junctionها تاریخ جدا ندارند و به نسخهٔ پروفایل وابسته‌اند. |
| `positionJobRequirementValid` فقط boolean | **RESOLVED** | `positionJobRequirementStatus`: `VALID` \| `INVALID` \| `NOT_APPLICABLE` + `positionJobRequirementSnapshotPolicy` (مستند برای Phase 7). |
| نام `relationType` vs `relationshipType` | **RESOLVED** | خروجی goals/competencies فیلد **`relationshipType`**. |
| بدون تست HTTP برای auth | **RESOLVED** | `tests/profile-resolution.routes.test.js` (۶ سناریو). |
| Competency / department «تاریخی» کامل نبود | **ACCEPTED BY DESIGN** | خطوط junction فقط `status: ACTIVE` دارند؛ تاریخ از نسخهٔ `EntityProfile` در `asOfDate` مشتق می‌شود. نام واحد کار (`department`) هنوز `status: ACTIVE` امروز را می‌گیرد (بدون تاریخچه وضعیت در مدل). |
| Permission = tenant-wide employee read | **ACCEPTED BY DESIGN** | هم‌تراز `goals.definitions.read`. |
| Legacy `profileId: null` روی junction | **DEFERRED TO PHASE 7** | Phase 7 هنگام Snapshot سیاست حذف/رد خطوط بدون trace کامل. |
| SUPER_ADMIN بدون عضویت tenant | **ACCEPTED BY DESIGN** | tenant gate یکسان با goal-definitions. |
| `asOfDate` آینده بدون قاعده کسب‌وکار | **DEFERRED TO PHASE 7** | فقط اعتبارسنجی `format: date`؛ محدودیت آینده در چرخه ارزیابی. |
| System actor برای batch Snapshot | **DEFERRED TO PHASE 7** | |

---

## 1. API و Tenant Isolation

**Endpoint:** `GET /api/companies/:companyId/employees/:employeeId/profile-resolution`

| Check | Result |
|-------|--------|
| Tenant gate قبل از permission | **PASS** |
| تطبیق `companyId` + `employeeId` | **PASS** (404) |
| COMPANY_ADMIN فقط tenant خود | **PASS** + تست HTTP |
| Employee فقط self | **PASS** + تست HTTP |
| Permission بدون دور زدن tenant | **PASS** |
| `asOfDate` | **PASS** (format + تست invalid query) |

---

## 2. PositionJobRequirement — Snapshot policy (Phase 7)

Job و Position **مستقل** می‌مانند. Resolve **متوقف نمی‌شود**؛ Phase 7 از context استفاده می‌کند:

| `positionJobRequirementStatus` | معنی | Snapshot (سیاست مصوب) |
|------------------------------|------|------------------------|
| `VALID` | ردیف در `PositionJobRequirement` وجود دارد | **مجاز** |
| `INVALID` | هر دو primary موجود، لینک نیست | **ممنوع** |
| `NOT_APPLICABLE` | یکی یا هر دو primary خالی | **تعیین تکلیف محصول** (`follow_product_default`) |

فیلدهای API: `positionJobRequirementValid` (boolean سازگار با قبل)، `positionJobRequirementStatus`, `positionJobRequirementSnapshotPolicy`.

---

## 3. Skipped / DB tests

| Test | بدون `DATABASE_URL` | با PostgreSQL محلی |
|------|---------------------|-------------------|
| PostgreSQL has Phase 2 entity profile indexes | skip | **pass** |
| entity_profile_sections company_id mismatch | skip | skip اگر seed دوم شرکت نباشد |
| goal_alignments trigger rejects cycle | skip | اجرا می‌شود؛ نیاز seed/داده (**ممکن است fail** اگر DB خالی) |
| goal_alignments_distinct_ends_check exists | skip | **pass** |

**توجه:** در CI باید `DATABASE_URL` ست شود؛ تست‌ها عمداً حذف نشده‌اند.

---

## 4. Traceability

Goals و Competencies شامل: `source`, `scope`, `ownerId`, `profileId`, `profileVersion`, **`relationshipType`**, `weight`/`priority` (هدف، در صورت وجود).

---

## 5. تاریخ و Versioning

| Scenario | بعد از Warning Resolution |
|----------|---------------------------|
| Assignment روی `asOfDate` | **PASS** (قبلاً) |
| EntityProfile نسخهٔ قدیمی | **PASS** — `SUPERSEDED` + `activatedAt` / effective window |
| Draft / Pending / Rejected | **PASS** — excluded |
| Goals روی پروفایل superseded | **PASS** — تعاریف `ACTIVE` روی همان `profileId` |

---

## 6. Performance

بدون N+1 اضافه؛ یک `findMany` گسترده‌تر برای `ACTIVE|SUPERSEDED` به‌ازای هر resolve. بدون cache/write.

---

## 7. Phase 7 readiness

| Criterion | Status |
|-----------|--------|
| Single entrypoint `resolveEmployeeProfile` | **PASS** |
| Traceability در JSON | **PASS** |
| Snapshot policy برای P–J | **PASS** (documented) |
| Immutability پس از Snapshot | مسئولیت Phase 7 |

---

## Summary by category (پس از اصلاح)

### PASS

- Tenant isolation + HTTP tests
- Temporal `EntityProfile` at `asOfDate`
- `relationshipType` naming
- PositionJobRequirement status شفاف برای Snapshot

### WARNING (باقی‌مانده — عمدی / Phase 7)

- Department `ACTIVE` بدون بعد تاریخی
- Legacy competency بدون `profileId`
- Permission breadth / SUPER_ADMIN gate
- System actor / future `asOfDate` rules

### BLOCKER

- **None**

---

*آخرین به‌روزرسانی: Phase 6 Warning Resolution.*