# Phase 8.3 — Full Matrix End-to-End Validation

**Scope:** Audit + test design + inject-based integration (no schema changes).  
**Baseline code:** through Phase 8.2.3 (`app.js`, `MATRIX_COMPLETION_PLAYBOOK.md`).

---

## 1. ماتریس قابلیت‌ها (۱۸ لایه)

وضعیت: **API** = مسیر HTTP در `src/`؛ **Test** = پوشش موجود؛ **Gap** = مانع اجرای playbook بدون راه‌حن جانبی.

| # | قابلیت | API اصلی | Permission (نمونه) | وابستگی | Test | Gap |
|---|--------|----------|-------------------|---------|------|-----|
| 1 | Company | `GET/POST /api/admin/companies`؛ `GET/PATCH /api/company/profile` | admin / `company_profile.*` | seed, auth | `company-admin.test.js`, `company-profile.test.js` | ایجاد شرکت فقط super-admin |
| 2 | Department | `/api/companies/:id/departments` CRUD + manager | `departments.*` | company tenant | `departments.phase5.test.js` | — |
| 3 | Position | `/api/company/positions` CRUD | `positions.*` | dept, legacy tenant | `catalog-management.test.js` | legacy prefix جدا از `:companyId` |
| 4 | Job | `/api/company/jobs` CRUD | `jobs.*` | company | `catalog-management.test.js` | همان legacy prefix |
| 5 | PositionJobRequirement | `/api/companies/:id/position-job-requirements` | `positions.read/write` | ACTIVE position+job | `phase-8-1`, **8.3 inject** | — |
| 6 | Employee | `/api/companies/:id/employees` | `employees.*` | person/user | route tests جزئی | — |
| 7 | Position Assignment (admin) | `.../employees/:eid/position-assignments` GET/POST/PATCH/end | `position_assignments.*` | position, employee | `phase-8-2-2`, **8.3 inject** | — |
| 8 | Job Assignment (admin) | `.../job-assignments` GET/POST/PATCH/end | `employees.write` | job | **8.3 inject** | — |
| 9 | Position Assignment (self) | `/api/me/profile/person/positions` | employee context | position | `person-position-profile.test.js` | — |
| 10 | Entity Profile | `/api/companies/:id/entity-profiles` | `assertGoalDefinitionActor` | scope owner | `entity-profile*.test.js` | — |
| 11 | Performance Goals | `.../entity-profiles/:id/goal-definitions` | goals.* | profile DRAFT/ACTIVE | `goal-definition.*.test.js` | — |
| 12 | Goal Alignment | `POST .../goal-alignments` | goals.definitions.alignment | definitions | service/route tests | — |
| 13 | Competency Profiles | submit/reject/apply + `competency-lines` | goals actor APPROVE | entity profile | `competency-profile.phase4.test.js` | section metadata `COMPETENCY=AI` |
| 14 | Competency Lines | `PUT .../competency-lines` | write on profile | competency catalog | همان | junction default `ADMIN` |
| 15 | Employee Competency | `/employee-competencies` | `employee_competencies.*` | competency | `employee-competency.authorization.test.js` | جدا از entity profile |
| 16 | Profile Resolution | `GET .../employees/:id/profile-resolution` | goals.read / admin / employee self | assignments, profiles, P-J | `profile-resolution.*.test.js` | mock ≠ DB full matrix |
| 17 | Evaluation Cycle | `evaluation-cycles` GET/POST/PATCH/cancel | `evaluation.cycles.read/write` | tenant | `evaluation.routes`, `evaluation-cycle-management`, **8.3** | — |
| 18 | Evaluation Assignment | create/PATCH/cancel + GET | `evaluation.assignments.*` | cycle, employees | همان | لیست per-cycle ندارد |
| 19 | Evaluation Snapshot | `POST .../profile-snapshot` | `evaluation.snapshot.capture` | assignment, P-J VALID | `evaluation-profile-snapshot.test.js`؛ DB skip | snapshot replace تاریخچه append نیست |

---

## 2. State Machine (مرجع)

**Cycle:** `DRAFT→SCHEDULED→ACTIVE→COMPLETED`؛ `cancel` از `DRAFT|SCHEDULED|ACTIVE` → `CANCELLED` (`evaluation-cycle.validation.js`).

**Assignment:** `PENDING`/`IN_PROGRESS` قابل PATCH/cancel؛ `SUBMITTED`/`REVIEWED` محافظت؛ نتایج ثبت‌شده → `EVALUATION_ASSIGNMENT_HAS_RESULTS`.

**Snapshot:** `force` فقط `PENDING|IN_PROGRESS` + cycle `DRAFT|SCHEDULED|ACTIVE` (`evaluation.validation.js`). Snapshot JSON روی assignment **تغییر نمی‌کند** مگر capture مجدد با `force`.

---

## 3. سناریوی End-to-End طراحی‌شده

همان Playbook Part 2، با **مسیر admin** جایگزین self-service برای مرحله ۳:

| مرحله | عملیات |
|-------|--------|
| 0–2 | Auth، catalog، dept، position، job، **P-J POST** |
| 3 | `POST` admin position + job assignment (به‌جای `/api/me`) |
| 4–6 | Entity profiles، goals، approve، alignments، competency lines، submit/apply |
| 9 | `GET profile-resolution?asOfDate=` |
| 10 | `POST` cycle → assignment → **snapshot** |

**DB کامل:** نیاز به `DATABASE_URL` + seed؛ تست‌های `goal-definition.db.test.js` و بررسی دستی snapshot.

---

## 4. تست‌های اجراشده (Phase 8.3)

### 4.1 Inject — زنجیره admin (`tests/phase-8-3-matrix-e2e.routes.test.js`)

| Case | نتیجه |
|------|--------|
| P-J → pos assign → job assign → cycle → list → eval assignment | **pass** |
| بدون permission | **403 pass** |
| tenant شرکت دیگر | **403 pass** |
| cancel cycle + audit | **pass** |
| end position assignment (تاریخچه حفظ) | **pass** |

```bash
node --test tests/phase-8-3-matrix-e2e.routes.test.js
# 5 pass
```

### 4.2 پوشش موجود (regression)

```bash
node --test tests/*.test.js test/*.test.js
# 247 pass, 1 fail (goal_alignments DB trigger), 1 skip
```

### 4.3 تست‌های طراحی‌شده ولی نیازمند DB

| سناریو | فایل پیشنهادی |
|--------|----------------|
| Resolution با assignment فعال + profiles ACTIVE | ترکیب seed + inject یا DB test |
| Snapshot immutability پس از تغییر entity profile | `evaluation-snapshot.db.test.js` گسترش |
| Employee چند assignment تاریخی | `person-position-profile` + admin end |
| Profile invalid در resolution | `profile-resolution.test.js` |

---

## 5. بررسی یکپارچگی داده (معیارهای طراحی)

| معیار | وضعیت در کد | اثبات تست |
|--------|-------------|-----------|
| Resolution با assignment فعال | `profile-resolution.service.js` | unit/route mocks |
| عدم نشت tenant | `companyId` در همهٔ where | inject 403 cross-company |
| Snapshot جدا از profile زنده | JSON روی assignment | validation + snapshot tests |
| پایان assignment تاریخچه را حفظ می‌کند | `ENDED`/`INACTIVE` بدون delete | phase-8-3 end test |
| لغو cycle حذف فیزیکی نمی‌کند | `status=CANCELLED` | phase-8-3 cancel test |
| P-J برای snapshot VALID | `assertPositionJobRequirementForSnapshot` | `evaluation.validation.test.js` |

**بدون DATABASE_URL:** یکپارچگی **کامل** پنج‌سطحی + goals/competency در resolution به‌صورت خودکار اجرا نمی‌شود — **شکاف تست**، نه لزوماً شکاف API.

---

## 6. اصلاحات انجام‌شده در فاز 8.3

| تغییر | علت | فایل |
|-------|-----|------|
| **هیچ تغییر production** | inject شکست واقعی نشان نداد | — |
| Mock harness | پشتیبانی inject زنجیره | `tests/helpers/matrix-e2e-world.js` |
| E2E inject | الزام مرحله ۳ | `tests/phase-8-3-matrix-e2e.routes.test.js` |

---

## 7. شکاف‌های کشف‌شده

| شکاف | شدت | توضیح |
|------|------|--------|
| **دو prefix سازمانی** | متوسط | positions/jobs تحت `/api/company/*`؛ matrix tenant تحت `/api/companies/:id/*` |
| **E2E DB یک‌پارچه** | متوسط | یک فایل تست واحد کل playbook با Prisma واقعی وجود ندارد |
| **List assignments per cycle** | پایین | فقط GET تکی assignment |
| **Snapshot history append-only** | پایین | `force` بازنویسی می‌کند (طراحی Phase 7) |
| **Legacy position-assignment ops** | پایین | correct/cancel/delete جدا از admin employee routes |

---

## 8. تصمیم‌های محصولی پیشنهادی

1. **یکسان‌سازی prefix** catalog (position/job) با `:companyId` برای کاهش خطای playbook.
2. **seed scenario** رسمی برای CI با `DATABASE_URL` (matrix smoke).
3. **سیاست لغو cycle** وقتی assignmentهای `SUBMITTED` مانده‌اند.
4. **Audit/read API** برای تاریخچه snapshot (اختیاری).

---

## 9. پوشش معماری پنج‌سطحی

| لایه | API admin بدون `/api/me` | در inject 8.3 |
|------|--------------------------|---------------|
| Company | ✓ (موجود) | mock tenant |
| Department | ✓ | — (DB) |
| Position | ✓ legacy | — |
| Job | ✓ legacy | mock ACTIVE |
| Employee | ✓ | mock |
| P-J | ✓ | **✓** |
| Assignments | ✓ | **✓** |
| Goals/Competency/Resolution | ✓ | service/route tests جدا |
| Evaluation | ✓ | **✓** cycle/assignment |
| Snapshot | ✓ | service/DB (نه inject chain) |

**تخمین پوشش API واقعی playbook:** ~**85%** مسیر HTTP موجود؛ **~55%** اثبات زنجیره کامل بدون DB؛ **~95%** با seed + تست‌های unit/route فعلی.

---

## 10. مراجع

- Playbook: `docs/MATRIX_COMPLETION_PLAYBOOK.md`
- Phase 8.1–8.2.3 reports
- اجرای سریع: `node --test tests/phase-8-3-matrix-e2e.routes.test.js`