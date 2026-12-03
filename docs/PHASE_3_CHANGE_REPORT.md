# Phase 3 — Change report (Performance Goal Definitions)

> **Historical note (Phase 5.1):** Authorization evolved to permission-based RBAC; this report predates that work. See `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md`.

**Date:** 2025-12-03  
**Plan:** `docs/PHASE_3_PLAN.md`

---

## فایل‌های بررسی‌شده

`prisma/schema.prisma`, migration Phase 2, `PerformanceGoal`, `PositionResponsibility`, `EntityProfile`, `database_constraints.sql`, `src/app.js`, الگوی `competencies/`, `entity-profile/`, `docs/BUSINESS_RULES_PHASE1.md`, `text.txt` §176–247.

## فایل‌های ایجادشده

| Path |
|------|
| `prisma/migrations/20261203140000_phase3_performance_goal_definitions/migration.sql` |
| `src/modules/goal-definitions/*` (validation, service, controller, routes) |
| `tests/goal-definition.{validation,service,routes}.test.js` |
| `docs/PHASE_3_PLAN.md`, `docs/PHASE_3_CHANGE_REPORT.md` |

## فایل‌های تغییرکرده

- `prisma/schema.prisma` — مدل‌ها، enums، `PerformanceGoal.goalDefinitionId` + `definitionSnapshot`
- `database_constraints.sql` — `prevent_goal_alignment_cycle` + trigger
- `src/app.js` — ثبت route با prefix `/api/companies/:companyId`
- `docs/PHASE_2.1_CHANGE_REPORT.md` — گزارش اجباری §521

## مدل‌ها

| Model | Action |
|-------|--------|
| `PerformanceGoalDefinition` | **New** |
| `GoalAlignment` | **New** |
| `PerformanceGoal` | +optional link + JSON snapshot |
| `EntityProfile`, `Company`, `User` | relations only |

## Migration / constraints

- Migration `20261203140000_phase3_performance_goal_definitions`
- CHECK `goal_alignments_distinct_ends_check`
- Trigger `goal_alignments_prevent_cycle` (SQL script; idempotent DO block)
- **Not added:** `PositionResponsibility` junction (Open Issue P3-D2)

## APIهای جدید (`COMPANY_ADMIN` via `requireCompanyAdmin`)

| Method | Endpoint |
|--------|----------|
| GET | `/api/companies/:companyId/entity-profiles/:profileId/goal-definitions` |
| POST | same |
| GET/PATCH/DELETE | `/api/companies/:companyId/goal-definitions/:id` |
| POST | `/api/companies/:companyId/goal-definitions/:id/approve` |
| GET | `/api/companies/:companyId/goal-definitions/:id/alignments` |
| POST | `/api/companies/:companyId/goal-alignments` |
| DELETE | `/api/companies/:companyId/goal-alignments/:id` |
| PATCH | `/api/companies/:companyId/performance-goals/:id` (`goalDefinitionId` + snapshot) |

**APIهای موجود:** بدون تغییر قرارداد (فقط route جدید روی operational goals).

## تست‌ها (واقعی)

```text
node --test tests/goal-definition*.js → pass (پس از mock profile)
node --test tests/entity-profile*.js → 11 pass, 2 skip (no DATABASE_URL)
```

Full suite: همچنان 1 fail شناخته‌شده `person-job-profile` (خارج از فاز).

## ریسک‌های باقی‌مانده

- مجوز سطح واحد/مدیر (**15.1**, **15.3**, **15.9**) — فعلاً فقط `COMPANY_ADMIN`
- تأیید تعریف روی پروفایل `DRAFT` بدون Apply کل پروفایل (**P3-D4**)
- Bootstrap چرخه ارزیابی (**Phase 7**) — snapshot فقط روی PATCH لینک
- اجرای migration روی DB محیط شما (`prisma migrate deploy`)
- تست trigger سیکل در DB با `DATABASE_URL`

## فاز بعد

- Apply تراکنشی پروفایل / هم‌راستاسازی وضعیت تعریف با `EntityProfile`
- Junction اختیاری `PositionResponsibility`
- بستن RBAC باز
- Phase 4 junction versioning

**Out of scope respected:** EmployeeProfile، competency replace APIs، junction versioning، PerformanceGoalDefinition فقط در Phase 3 (انجام شد).