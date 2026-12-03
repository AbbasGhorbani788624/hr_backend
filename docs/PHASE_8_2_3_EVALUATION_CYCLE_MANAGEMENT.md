# Phase 8.2.3 — Evaluation Cycle Management API

## مرحله ۱ — ممیزی (وضعیت قبل از 8.2.3)

### CycleStatus (Prisma `CycleStatus`)

`DRAFT` → `SCHEDULED` → `ACTIVE` → `COMPLETED` | `CANCELLED` (terminal)

**قبل از 8.2.3:** فقط `POST /evaluation-cycles` (ایجاد). هیچ State Machine در کد نبود؛ snapshot policy در `evaluation.validation.js`.

### EvaluationAssignmentStatus

`PENDING` → `IN_PROGRESS` → `SUBMITTED` → `REVIEWED` | `CANCELLED`

Snapshot: JSON روی `EvaluationAssignment.snapshot`؛ `force` فقط برای `PENDING`/`IN_PROGRESS` و cycle در `DRAFT`/`SCHEDULED`/`ACTIVE`.

### APIهای موجود (پیش از 8.2.3)

| Method | Path | Permission |
|--------|------|------------|
| POST | `/evaluation-cycles` | `evaluation.cycles.write` |
| POST | `/evaluation-cycles/:cycleId/assignments` | `evaluation.assignments.write` |
| GET | `/evaluation-assignments/:assignmentId` | read / admin / evaluator / evaluatee |
| POST | `/evaluation-assignments/:id/profile-snapshot` | `evaluation.snapshot.capture` |

**کامل بود (بدون بازنویسی):** `GET assignment`, snapshot capture, authorization evaluator/evaluatee.

### Tenant

`requireGoalDefinitionTenantGate` + `assertTenantCompanyGate` در helpers.

### روابط

`EvaluationCycle` → `assignments`, `performanceGoals`, `performanceEvaluations`, `competencyAssessments` (بدون حذف فیزیکی؛ `onDelete: Restrict`).

---

## طرح State Machine (اعمال‌شده در 8.2.3)

### انتقال وضعیت چرخه (PATCH `status`)

| از | به مجاز |
|----|---------|
| DRAFT | DRAFT, SCHEDULED, ACTIVE |
| SCHEDULED | SCHEDULED, ACTIVE |
| ACTIVE | ACTIVE, COMPLETED |
| COMPLETED | COMPLETED فقط |
| CANCELLED | CANCELLED فقط |

**لغو:** `POST .../cancel` از `DRAFT`/`SCHEDULED`/`ACTIVE` → `CANCELLED` (نه از PATCH).

### قفل ویرایش

| وضعیت چرخه | PATCH |
|-----------|--------|
| COMPLETED / CANCELLED | ممنوع |
| DRAFT / SCHEDULED | همه فیلدهای schema (مگر قفل Snapshot) |
| ACTIVE | فقط: name, description, پرچم‌ها, peer*, isAnonymous, status (به COMPLETED) |

**قفل Snapshot:** اگر حداقل یک assignment با `snapshot != null` → تغییر `startDate`, `endDate`, `evaluationCategory`, `periodType`, `evaluationStart`, `evaluationEnd` ممنوع.

### Assignment

- **PATCH (admin):** فقط `weight`, `status` (`PENDING`/`IN_PROGRESS`); بدون تغییر ساختاری؛ پس از snapshot فقط `weight`/`status`.
- **لغو:** فقط `PENDING`/`IN_PROGRESS`؛ نه `SUBMITTED`/`REVIEWED`؛ نه اگر `performanceEvaluationItem` یا `competencyAssessmentItem` وجود دارد.
- **GET جزئیات:** همان endpoint قبلی (تکرار نشد).

---

## مرحله ۲ و ۳ — APIهای اضافه‌شده

| Method | Path | Permission |
|--------|------|------------|
| GET | `/api/companies/:companyId/evaluation-cycles` | `evaluation.cycles.read` |
| GET | `/api/companies/:companyId/evaluation-cycles/:cycleId` | `evaluation.cycles.read` |
| PATCH | `/api/companies/:companyId/evaluation-cycles/:cycleId` | `evaluation.cycles.write` |
| POST | `/api/companies/:companyId/evaluation-cycles/:cycleId/cancel` | `evaluation.cycles.write` |
| PATCH | `/api/companies/:companyId/evaluation-assignments/:assignmentId` | `evaluation.assignments.write` |
| POST | `/api/companies/:companyId/evaluation-assignments/:assignmentId/cancel` | `evaluation.assignments.write` |

### Audit

| Action | Entity |
|--------|--------|
| `EVALUATION_CYCLE_UPDATED` | EVALUATION_CYCLE |
| `EVALUATION_CYCLE_CANCELLED` | EVALUATION_CYCLE (+ شمار assignmentهای باز لغوشده) |
| `EVALUATION_ASSIGNMENT_UPDATED` | EVALUATION_ASSIGNMENT |
| `EVALUATION_ASSIGNMENT_CANCELLED` | EVALUATION_ASSIGNMENT |

**لغو چرخه:** assignmentهای `PENDING`/`IN_PROGRESS` → `CANCELLED`؛ snapshot و رکوردهای تکمیل‌شده دست‌نخورده.

---

## فایل‌های تغییرکرده

- `src/modules/evaluations/evaluation-cycle.validation.js` (جدید)
- `src/modules/evaluations/evaluation-assignment.validation.js` (جدید)
- `src/modules/evaluations/evaluation-cycle.service.js`
- `src/modules/evaluations/evaluation-assignment.service.js`
- `src/modules/evaluations/evaluation.controller.js`
- `src/modules/evaluations/evaluation.routes.js`
- `tests/evaluation-cycle-management.test.js` (جدید)
- `tests/evaluation.routes.test.js`

## Migration

**نیاز نیست** — فقط منطق و HTTP.

## تست‌ها

```text
node --test tests/evaluation-cycle-management.test.js tests/evaluation.routes.test.js tests/evaluation.authorization.test.js
→ 32 pass (مجموع این سه فایل در آخرین اجرا)
```

پوشش: state transition، snapshot lock، audit cancel، 403 read/write جدا، regression routeهای قبلی.

## شکاف‌های باقی‌مانده

- لیست assignmentهای یک چرخه (endpoint اختصاصی)
- فعال‌سازی خودکار `ACTIVE` بر اساس تاریخ
- تاریخچه چند نسخه snapshot (هنوز replace با `force`؛ بدون تغییر در این فاز)
- Bootstrap goals / performance از snapshot (موجود؛ خارج از scope)

## تصمیمات معماری (برای تأیید محصول)

1. **لغو چرخه** assignmentهای باز را `CANCELLED` می‌کند ولی SUBMITTED/REVIEWED را نگه می‌دارد — اگر چرخه با ارزیابی‌های نیمه‌تمام لغو شود، ممکن است نیاز به سیاست HR اضافی باشد.
2. **ACTIVE cycle** — تاریخ‌های دوره بعد از snapshot قفل می‌شوند حتی اگر چرخه هنوز ACTIVE باشد.
3. **`evaluation.cycles.read`** برای COMPANY_ADMIN از seed/migration 8.2.1 روی نقش system admin است؛ نقش سفارشی باید صریحاً grant شود.

---

*Playbook: `docs/MATRIX_COMPLETION_PLAYBOOK.md` §1.7 به‌روز شود.*