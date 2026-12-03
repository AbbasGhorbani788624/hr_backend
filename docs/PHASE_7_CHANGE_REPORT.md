# Phase 7 — Evaluation Integration — Change Report

**Source:** `text.txt` §452–495, Phase 6 `resolveEmployeeProfile`.

## API design

| Method | Endpoint | کاربرد | دسترسی | Service |
|--------|----------|--------|--------|---------|
| POST | `/api/companies/:companyId/evaluation-cycles` | ایجاد چرخه ارزیابی | Tenant gate + `COMPANY_ADMIN` | `createEvaluationCycle` |
| POST | `/api/companies/:companyId/evaluation-cycles/:cycleId/assignments` | تخصیص ارزیابی | همان | `createEvaluationAssignment` |
| POST | `/api/companies/:companyId/evaluation-assignments/:assignmentId/profile-snapshot` | ثبت Snapshot پروفایل مؤثر | `COMPANY_ADMIN` \| `evaluation.snapshot.capture` | `captureAssignmentProfileSnapshot` |
| GET | `/api/companies/:companyId/evaluation-assignments/:assignmentId` | بازیابی تخصیص + Snapshot (Audit) | Admin \| `evaluation.assignments.read` \| evaluator/evaluatee | `getEvaluationAssignment` |

**Snapshot query:** `asOfDate?`, `force?`, `bootstrapGoals?`, `allowNotApplicableSnapshot?` (Phase 7.1).

**Idempotency (7.1):** هر snapshot ذخیره‌شده معتبر (`schemaVersion === 1` یا legacy `profileResolution`/`capturedAt`) بدون `force` بازنویسی نمی‌شود. Capture داخل transaction با `FOR UPDATE`.

**Position–Job (7.1):** `INVALID` → 409؛ `NOT_APPLICABLE` → 409 مگر `allowNotApplicableSnapshot=true`.

> **See also:** `docs/PHASE_7_1_CHANGE_REPORT.md`

## Snapshot payload (`EvaluationAssignment.snapshot`)

- `schemaVersion`, `capturedAt`, `asOfDate`, `resolvedByUserId`
- `warnings[]` (مثلاً competency بدون `profileId`)
- `profileResolution` — خروجی کامل `resolveEmployeeProfile`

## PerformanceGoal bootstrap

پس از اولین Snapshot موفق، برای هر goal در resolve یک `PerformanceGoal` در همان `cycleId`/`employeeId` ساخته می‌شود (اگر قبلاً وجود نداشته باشد) با:

- `goalDefinitionId` + `definitionSnapshot` (شامل traceability)
- **بدون** به‌روزرسانی خودکار پس از تغییر تعریف — فقط Snapshot اولیه

`EmployeeCompetency` دست‌نخورده است (وضعیت واقعی ارزیابی).

## Files created

- `src/modules/evaluations/evaluation.authorization.js`
- `src/modules/evaluations/evaluation-cycle.service.js`
- `src/modules/evaluations/evaluation-assignment.service.js`
- `src/modules/evaluations/evaluation-profile-snapshot.service.js`
- `src/modules/evaluations/evaluation.controller.js`
- `src/modules/evaluations/evaluation.routes.js`
- `tests/evaluation-profile-snapshot.test.js`
- `tests/evaluation.routes.test.js`
- `docs/PHASE_7_CHANGE_REPORT.md`

## Files changed

- `src/app.js` — register evaluation routes

## Models / migrations

- Phase 7: بدون تغییر schema.
- Phase 7.1: `20261203200000_phase71_evaluation_hardening` — permissions + `performance_goals_cycle_employee_definition_key`.

## Tests run

```text
node --test tests/evaluation-profile-snapshot.test.js tests/evaluation.routes.test.js
node --test tests/*.test.js test/*.test.js
```

```
node --test tests/*.test.js test/*.test.js
# tests 191 | pass 189 | fail 0* | skipped 4*
# * با DATABASE_URL: یک شکست از قبل در goal_alignments cycle (seed)؛ بدون DATABASE_URL همان ۴ skip
```

## Risks / Phase 8+

- `force=true` Snapshot را بازنویسی می‌کند ولی به عمد `PerformanceGoal` تکراری نمی‌سازد.
- مجوزهای granular برای ارزیابی (غیر از `COMPANY_ADMIN`) هنوز در catalog نیست.
- عملیات finalize assignment (وضعیت SUBMITTED) جداگانه در فاز بعد در صورت نیاز.

## Decisions for later

- مهاجرت competency snapshot به مدل جدا (در صورت نیاز گزارش‌گیری سنگین).
- نقش HR با permission اختصاصی به‌جای تنها company admin.