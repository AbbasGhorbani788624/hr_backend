# Phase 8.1 — Matrix Completion API Gap Analysis

**Baseline:** Phase 7.2 + Phase 8.1 implementation (this document).  
**Goal:** Run the five-level HR matrix (`Company → Department → Position → Job → Employee`) plus goals, competencies, assignments, profile resolution, and evaluation **without manual SQL** and **without requiring the employee to self-enter org data**.

**Sources (verified in repo):** `prisma/schema.prisma`, `src/app.js`, `src/modules/position-job-requirements/*`, `src/modules/employee-assignments/*`, `person-*-profile.service.js`, `competency-profile.service.js`, `evaluation.authorization.js`, `profile-resolution.service.js`, `MATRIX_COMPLETION_PLAYBOOK.md`.

---

## Executive summary

| Area | Pre–8.1 gap | Phase 8.1 status |
|------|-------------|------------------|
| Position ↔ Job link (matrix requirement) | Model existed; **no HTTP API** | **Implemented** — `/api/companies/:companyId/position-job-requirements` |
| Admin position assignment | Only `/api/me/profile/person/positions` | **Implemented** — `POST/GET .../employees/:employeeId/position-assignments` |
| Admin job assignment | Only `/api/me/profile/person/jobs` | **Implemented** — `POST/GET .../employees/:employeeId/job-assignments` |
| Evaluation cycle create | ~~`assertEvaluationAdmin`~~ → **Phase 8.2.1:** `evaluation.cycles.write` + `evaluation.assignments.write` | **Implemented** — see migration `20261204100000_phase821_evaluation_rbac` |
| Competency workflow | Documented from code | Unchanged behavior; manual data uses junction `source: ADMIN` |

**Shared logic:** `src/modules/employee-assignments/assignment-primary.js` is used by admin services and person-profile services (primary demotion).

**Tests:** `tests/phase-8-1-management-apis.test.js` (service-level mocks).

**Migration:** None required — tables already exist.

---

## بخش اول — PositionJobRequirement API

### مدل و روابط (کد)

`PositionJobRequirement` در `prisma/schema.prisma` (حدود خط 773):

- فیلدها: `companyId`, `positionId`, `jobId`, `isPrimary`, `requiredExperience`, `allocationPercentage`, `description`
- **بدون** `status` / `startDate` / `endDate` — غیرفعال‌سازی در API = **DELETE** (نه soft-end)
- `@@unique([positionId, jobId])` — جلوگیری از تکرار
- FK ترکیبی `(positionId, companyId)` و `(jobId, companyId)` — tenant-safe

**مصرف‌کنندگان:**

- `profile-resolution.service.js` — اعتبارسنجی لینک پست–شغل در resolution
- `evaluation.validation.js` → `assertPositionJobRequirementForSnapshot` — snapshot ارزیابی

### APIهای پیاده‌سازی‌شده

| Method | Path | Permission (service) | Service |
|--------|------|---------------------|---------|
| GET | `/api/companies/:companyId/position-job-requirements` | `positions.read` | `listPositionJobRequirements` |
| POST | `/api/companies/:companyId/position-job-requirements` | `positions.write` | `createPositionJobRequirement` |
| PATCH | `/api/companies/:companyId/position-job-requirements/:linkId` | `positions.write` | `updatePositionJobRequirement` |
| DELETE | `/api/companies/:companyId/position-job-requirements/:linkId` | `positions.write` | `deletePositionJobRequirement` |

- **Tenant:** `requireGoalDefinitionTenantGate` + `companyId` در هر query
- **Validation:** `assertPositionAndJob` — هر دو `ACTIVE` و همان `companyId`
- **Duplicate:** P2002 → `POSITION_JOB_REQUIREMENT_DUPLICATE`
- **Primary:** هنگام `isPrimary: true`، سایر لینک‌های همان `positionId` demote می‌شوند (مشابه منطق snapshot، نه مدل موازی)

### Request schemas (خلاصه)

**POST body:** `{ positionId, jobId, isPrimary?, requiredExperience?, allocationPercentage?, description? }`  
**PATCH body:** هرکدام از فیلدهای بالا (جز ids)  
**GET query:** `positionId?`, `jobId?`

### Integration test

`tests/phase-8-1-management-apis.test.js` — primary demotion + tenant filter.

### محدودیت طراحی (باقی‌مانده برای فاز بعد)

اگر محصول به «پایان اعتبار زمانی» برای **نیاز پست–شغل** نیاز داشته باشد، به migration و توسعه resolution/snapshot لازم است — **فعلاً با DELETE**.

---

## بخش دوم — Employee Assignment Management API

### وضعیت قبل

ایجاد انتساب فقط در:

- `person-position-profile.service.js` → `/api/me/profile/person/positions`
- `person-job-profile.service.js` → `/api/me/profile/person/jobs`

### APIهای پیاده‌سازی‌شده (مدیریتی)

| Method | Path | Permission | Service |
|--------|------|------------|---------|
| GET | `/api/companies/:companyId/employees/:employeeId/position-assignments` | `position_assignments.read` | `listAdminPositionAssignments` |
| POST | `/api/companies/:companyId/employees/:employeeId/position-assignments` | `position_assignments.write` | `createAdminPositionAssignment` |
| GET | `/api/companies/:companyId/employees/:employeeId/job-assignments` | `employees.read` | `listAdminJobAssignments` |
| POST | `/api/companies/:companyId/employees/:employeeId/job-assignments` | `employees.write` | `createAdminJobAssignment` |

**POST position body:** `positionId`, `startDate` required; `assignmentType?`, `isPrimary?`, `endDate?`, `allocationPercentage?`, `workDepartmentId?`  
**POST job body:** `jobId`, `startDate` required; `isPrimary?`, `proficiencyLevel?`, `endDate?`, `status?`, `description?`

### قواعد پیاده‌سازی

- Tenant: employee باید در همان `companyId` باشد (`assertEmployeeInCompany`)
- Position: lock + `ACTIVE` در tenant (`$queryRaw` / `findFirst` همان الگوی person-profile)
- Job: `ensureActiveJob`
- Primary: `demoteOverlappingPrimaryPositionAssignments` / `demoteOverlappingPrimaryJobAssignments` (`assignment-primary.js`)
- `workDepartmentId`: `assertValidWorkDepartment` در صورت ارسال
- **Audit:** `auditLog` با `EMPLOYEE_POSITION_ASSIGNMENT_CREATED` / `EMPLOYEE_JOB_ASSIGNMENT_CREATED` (الگوی `position-assignment.service.js`)
- **Person APIs:** بدون تغییر قرارداد؛ demotion مشترک شد

### شکاف‌های عمدی (فاز بعد)

- ~~PATCH/END انتساب توسط admin~~ — **Phase 8.2.2** (`PATCH` + `POST .../end` برای position و job)
- هم‌ترازی کامل read permission برای job list (`employees.read` vs `position_assignments.read`) — قابل یکسان‌سازی در 8.2

### Integration test

همان فایل `phase-8-1-management-apis.test.js` — audit + proficiency validation.

---

## بخش سوم — Evaluation Authorization

### وضعیت پس از Phase 8.2.1

| Permission | Code | مصرف |
|------------|------|------|
| مشاهده چرخه | `evaluation.cycles.read` | Catalog + نقش سفارشی (آماده برای endpointهای read آینده) |
| مدیریت چرخه | `evaluation.cycles.write` | `POST .../evaluation-cycles` → `assertEvaluationCycleWrite` |
| مشاهده تخصیص | `evaluation.assignments.read` | `GET .../evaluation-assignments/:id` + evaluator/evaluatee |
| ایجاد تخصیص | `evaluation.assignments.write` | `POST .../evaluation-cycles/:cycleId/assignments` → `assertEvaluationAssignmentWrite` |
| Snapshot | `evaluation.snapshot.capture` | بدون تغییر — `assertEvaluationSnapshotCapture` |

- Tenant: `assertTenantCompanyGate` سپس `assertOrganizationPermission` (همان الگوی organization RBAC)
- `COMPANY_ADMIN`: دسترسی ضمنی از `assertOrganizationPermission` / `isCompanyAdmin`
- **`assertEvaluationAdmin` حذف شد** — بدون Hard-code نقش
- Migration: `prisma/migrations/20261204100000_phase821_evaluation_rbac` (catalog + grant فقط برای `COMPANY_ADMIN` system role)

### پیکربندی نقش سفارشی (مثال HR)

به نقش شرکت، مجوزهای assignable را بدهید (حداقل برای ماتریکس):

- `evaluation.cycles.write`
- `evaluation.assignments.write`
- `evaluation.assignments.read`
- `evaluation.snapshot.capture` (در صورت نیاز به snapshot)

**نکته:** مجوزها به‌صورت خودکار به همه نقش‌های سفارشی داده **نمی‌شوند** — باید از UI/API نقش‌ها (`rbac.roles.manage` فقط COMPANY_ADMIN) تنظیم شوند.

---

## بخش چهارم — Competency Workflow

استخراج از `competency-profile.service.js` و `entity-profile.routes.js`:

| Step | Route | Actor | State transition |
|------|-------|-------|------------------|
| **Submit** | `POST .../competency-section/submit` | `assertGoalDefinitionActor` → WRITE | Profile + COMPETENCY section + junction lines `DRAFT` → `PENDING_APPROVAL` |
| **Reject** | `POST .../competency-section/reject` | APPROVE | فقط `PENDING_APPROVAL` → `DRAFT` (profile, section, lines) |
| **Apply** | `POST .../entity-profiles/:profileId/apply` | APPROVE (`assertGoalDefinitionActor` APPROVE) | Profile → `ACTIVE`; prior ACTIVE same owner → `SUPERSEDED`; sections/lines promote; **مرحله مستقل بعد از تأیید محتوا** — خودش «تأیید نهایی + activation» است (نه جایگزین approve جدا برای competency؛ برای **اهداف** مسیر `goal-definitions/:id/approve` جداست) |

**Apply vs Approve (اهداف):** برای competency، مسیر واحد apply است که هم مجوز approver می‌خواهد هم activation انجام می‌دهد. Submit قبل از apply الزامی برای workflow استاندارد (`PENDING_APPROVAL` در reject؛ apply از `assertApplyableCompetencyProfile`).

### Source — Section metadata vs Junction

| لایه | محل | مقدار پیش‌فرض | توصیه playbook دستی |
|------|-----|---------------|---------------------|
| Section metadata | `createDraftEntityProfileTx` — `defaultSectionSources.COMPETENCY` | **`AI`** (`entity-profile.service.js`) | metadata فقط برچسب بخش است؛ برای داده دستی junction مهم‌تر است |
| Junction lines | `replaceCompetencyLinesForProfile` | **`source = "ADMIN"`** (پیش‌فرض پارامتر) | هنگام `PUT .../competency-lines` بدون override |

برای داده دستی: از `PUT competency-lines` استفاده کنید (ADMIN روی خطوط). عدم تطابق metadata `AI` با خطوط `ADMIN` در کد **مجاز** است و روی effective logic خطوط متکی است.

---

## بخش پنجم — جدول قابلیت‌ها (Route / Schema / Permission / Service / Tenant / Test / Migration)

### 1. PositionJobRequirement (پیاده‌سازی شده)

| Item | Value |
|------|-------|
| Routes | § بخش اول |
| Permissions | `positions.read` / `positions.write` |
| Service | `position-job-requirement.service.js` |
| Tenant | `companyId` + gate |
| Test | `phase-8-1-management-apis.test.js` |
| Migration | **None** |

### 2. Admin position assignment (پیاده‌سازی شده)

| Item | Value |
|------|-------|
| Permissions | `position_assignments.read` / `position_assignments.write` |
| Service | `admin-position-assignment.service.js` |
| Tenant | employee + position در company |
| Test | همان فایل |
| Migration | **None** |

### 3. Admin job assignment (پیاده‌سازی شده)

| Item | Value |
|------|-------|
| Permissions | `employees.read` / `employees.write` |
| Service | `admin-job-assignment.service.js` |
| Tenant | employee + job در company |
| Test | همان فایل |
| Migration | **None** |

### 4. Evaluation cycles (Phase 8.2.1 — done)

| Item | Value |
|------|-------|
| Routes | `/api/companies/:companyId/evaluation-cycles`, `.../assignments` |
| Permissions | `evaluation.cycles.write`, `evaluation.assignments.write` |
| Service | `evaluation.authorization.js` |
| Migration | `20261204100000_phase821_evaluation_rbac` |
| Tests | `tests/evaluation.authorization.test.js`, extended `evaluation.routes.test.js` |

### 5. Competency (موجود — بدون تغییر 8.1)

| Item | Value |
|------|-------|
| Routes | `entity-profile.routes.js` |
| Service | `competency-profile.service.js` |
| Test | `competency-profile.phase4.test.js` |

---

## ثبت در `app.js`

```text
/api/companies/:companyId/position-job-requirements
/api/companies/:companyId/employees/:employeeId/position-assignments
/api/companies/:companyId/employees/:employeeId/job-assignments
```

---

## نتیجه‌گیری (۴ سؤال)

### 1. شکاف‌های واقعاً مانع سناریوی کامل

| شکاف | مانع؟ |
|------|--------|
| نبود HTTP برای PositionJobRequirement | **بود** — **رفع شد در 8.1** |
| نبود admin assignment APIs | **بود** — **رفع شد در 8.1** |
| ~~Evaluation cycle فقط COMPANY_ADMIN~~ | **رفع شد (8.2.1)** — نیاز به grant صریح |
| عدم PATCH/پایان انتساب admin | **جزئی** — می‌توان با person + legacy work-dept patch موقت زد؛ برای ops کامل PATCH/END لازم است |
| validity تاریخی روی PositionJobRequirement | **خیر** برای MVP — DELETE کافی است مگر الزام محصول |

### 2. APIهای ضروری برای محصول نهایی

1. **PositionJobRequirement** (CRUD) — ضروری برای resolution + snapshot  
2. **Admin position/job assignment** (حداقل CREATE) — ضروری برای ماتریکس بدون self-service  
3. **Entity profile + competency-lines + submit/apply** — موجود  
4. **Profile resolution + evaluation snapshot** — موجود  
5. ~~**Evaluation cycle با permission-based admin**~~ — **done 8.2.1**  

### 3. قابلیت‌هایی که با API فعلی کافی‌اند

- Company / Department / Position / Job catalog (`/api/company/*` و tenant competencies)
- Employee CRUD (`/api/companies/:companyId/employees`)
- Goals (`goal-definitions` + approve)
- Entity profiles و competency workflow
- Profile resolution و compare
- Employee competencies (Phase 7.2)
- Person `/api/me/...` برای سناریوی کارمند-محور

### 4. ترتیب پیشنهادی پیاده‌سازی

1. ~~PositionJobRequirement HTTP~~ (**done 8.1**)  
2. ~~Admin assignment CREATE/LIST~~ (**done 8.1**)  
3. ~~**Evaluation `evaluation.cycles.write`**~~ (**done 8.2.1**)  
4. **Admin assignment PATCH/END/CANCEL** (reuse person-profile یا `position-assignment.service`)  
5. (اختیاری) تاریخ اعتبار PositionJobRequirement + هم‌راست‌سازی resolution  
6. (اختیاری) یکسان‌سازی `COMPETENCY` section metadata به `ADMIN` برای گزارش‌های یکدست  

---

## سناریوی playbook پس از 8.1 (خلاصه)

1. سازمان و کاتالوگ — APIs موجود  
2. `POST position-job-requirements` — لینک پست–شغل  
3. `POST employees` + `POST .../position-assignments` + `POST .../job-assignments`  
4. Entity profiles (scope POSITION/JOB/EMPLOYEE) + `competency-lines` + submit + apply  
5. Goals approve  
6. Profile resolution / evaluation snapshot — **نیاز به PositionJobRequirement + assignments**  
7. Evaluation cycle — **نیاز به admin یا permission فاز بعد**

---

*Generated from repository inspection and Phase 8.1 implementation. Update `MATRIX_COMPLETION_PLAYBOOK.md` § gaps when syncing docs.*