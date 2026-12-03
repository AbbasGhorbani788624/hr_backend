# Phase 3 — Performance Goal Definitions (plan)

> **Historical note (Phase 5.1):** Role-based HR assumptions in this plan are superseded by `docs/RBAC_ARCHITECTURE.md`.

**Status:** Pre-implementation design (per `text.txt` §539–563). **Do not** start Apply, junction versioning, or Phase 4 work here.

**Rules:** `text.txt` (176–247), (503–614), `docs/BUSINESS_RULES_PHASE1.md` §1.2, §5, §11.

---

## 1. بررسی ساختار موجود (وابستگی‌ها)

### فایل‌های / لایه‌های بررسی‌شده

| Area | Path | Finding |
|------|------|---------|
| Schema | `prisma/schema.prisma` | `EntityProfile` + sections (Phase 2); `PerformanceGoal` (cycle employee goals); `PositionResponsibility`; **no** `PerformanceGoalDefinition` / `GoalAlignment` |
| Migration | `prisma/migrations/20261203120000_phase2_entity_profile_ai/` | Composite FK patterns for tenant integrity |
| SQL | `database_constraints.sql` | Tree cycle pattern (`prevent_tree_cycle`) reusable for alignment DAG |
| Entity profile services | `src/modules/entity-profile/*.js` | **No HTTP** — `createDraftEntityProfile`, `createAiRun` only |
| Performance goals in API | `src/modules/position-assignments/position-assignment.service.js` | Counts `performanceGoals` for dependency checks — **no** goal CRUD routes |
| Evaluation | `EvaluationCycle` in schema | **No** cycle bootstrap / snapshot API in `src/app.js` |
| Positions | `PositionResponsibility` | Standalone; no link to goals yet |
| Tests | `tests/entity-profile*.js`, assignment tests | Regression baseline for tenant/FK patterns |
| Auth | `src/middleware/companyAdmin.js`, `companyContext.js` | Today: **COMPANY_ADMIN**-centric (`Open Issue` 15.1, 15.3) |

### استفاده از مدل‌های درگیر

| Model | Route | Service | Seed | Migration | Test |
|-------|-------|---------|------|-----------|------|
| `EntityProfile` | — | `entity-profile.service` | (seed if any) | Phase 2 | validation/hardening |
| `PerformanceGoal` | — | assignment dependency count | yes | existing | position-assignment ops |
| `PositionResponsibility` | (position routes) | positions module | yes | existing | catalog/positions |
| `PerformanceGoalDefinition` | **new** | **new** | **new** | **new** | **new** |
| `GoalAlignment` | **new** | **new** | — | **new** | **new** |

---

## 2. طراحی مدل (هم‌راستا با موجود؛ بدون فیلد تکراری بی‌جهت)

### 2.1 `PerformanceGoalDefinition`

هر ردیف به **یک** `EntityProfile` (همان `companyId`) وصل می‌شود — مالک از روی پروفایل است، نه ستون‌های owner تکراری.

| Field | Type | Notes |
|-------|------|--------|
| `id` | UUID | |
| `companyId` | UUID | FK `Company`; composite with profile |
| `profileId` | UUID | FK `(profileId, companyId) → entity_profiles(id, company_id)` |
| `title` | String | Required |
| `description` | Text? | |
| `measurementMethod` | Text? | Align naming with `PositionResponsibility.measurementMethod` |
| `targetValue` | Decimal? | `Decimal(18,4)` like KPIs |
| `unit` | String? | |
| `weight` | Decimal? | `Decimal(10,2)` like `PerformanceGoal.weight` |
| `priority` | Int? | Optional ordering |
| `source` | `EntityProfileContentSource` | Reuse enum (ADMIN / AI / EMPLOYEE_INPUT) |
| `status` | **New enum** `PerformanceGoalDefinitionStatus` | See §2.3 |
| `sortOrder` | Int? | Stable list order within profile version |
| `createdById` | UUID | FK User |
| `approvedById` | UUID? | Set on approve transition (service, not on draft create) |
| `approvedAt` | DateTime? | |
| `createdAt` / `updatedAt` | DateTime | |

**Indexes / constraints:**

- `@@unique([id, companyId])` (tenant pattern)
- `@@index([profileId, status])`
- Partial unique (optional Phase 3): one **ACTIVE** definition line per `(profileId, title)` — **Open Issue P3-D1** if product wants duplicate titles across superseded rows

Definitions belong to a **profile version**; changing org truth → new `EntityProfile.version`, new definition rows (no UPDATE-in-place on ACTIVE profile per Phase 1 §6.3). Editing drafts on `DRAFT` profile allowed.

### 2.2 `GoalAlignment`

| Field | Type | Notes |
|-------|------|--------|
| `id` | UUID | |
| `companyId` | UUID | |
| `fromDefinitionId` | UUID | Composite FK to definition `(id, companyId)` |
| `toDefinitionId` | UUID | Same |
| `alignmentType` | `GoalAlignmentType` | `VERTICAL` \| `HORIZONTAL` |
| `createdById` | UUID | |
| `createdAt` | DateTime | |

**Constraints:**

- `fromDefinitionId <> toDefinitionId`
- `@@unique([companyId, fromDefinitionId, toDefinitionId, alignmentType])` (no duplicate edge)
- **Anti-cycle:** trigger/function on insert/update (adapt `prevent_tree_cycle` / `preflight_tree_cycle_count` in `database_constraints.sql` for `goal_alignments` directed graph)
- Does **not** replace `Department.parentId` or org structure (Phase 1 §1.4)

### 2.3 Enums (proposed)

```text
PerformanceGoalDefinitionStatus: DRAFT, PENDING_APPROVAL, ACTIVE, SUPERSEDED, ARCHIVED
GoalAlignmentType: VERTICAL, HORIZONTAL
```

Map approval lifecycle to §6 `EntityProfile` where possible; full cross-machine enforcement deferred to Apply phase (still **not** Phase 3 Apply transaction for whole profile).

### 2.4 `PositionResponsibility` link (optional)

If product needs explicit duty↔goal link without merging models:

**`PositionResponsibilityGoalDefinition`** (junction)

| Field | Notes |
|-------|--------|
| `positionResponsibilityId` | FK `PositionResponsibility` |
| `goalDefinitionId` | FK `(id, companyId)` |
| `companyId` | Validated via position → company (derive or composite FK through position) |

**Open Issue P3-D2:** M:N required on day one vs defer until UI needs it.

### 2.5 `PerformanceGoal` (operational) — additive only

| Field | Notes |
|-------|--------|
| `goalDefinitionId` | Nullable FK `(goalDefinitionId, companyId) → performance_goal_definitions(id, company_id)` |
| `definitionSnapshot` | `Json?` — frozen copy at link or cycle bootstrap |

**Snapshot rule (`text.txt`):** When an evaluation cycle starts for an employee, evaluation data must not change when the definition later changes. Implementation split:

1. **Phase 3:** On `PATCH` linking definition → populate `definitionSnapshot` from current definition fields (service).
2. **Phase 7 (`text.txt`):** Central `bootstrapCycleGoals` copies definitions into `PerformanceGoal` rows + snapshot — **route may not exist yet**; expose **service function** + unit tests in Phase 3 if no cycle API.

Existing `parentGoalId` hierarchy on `PerformanceGoal` **unchanged** (operational tree ≠ `GoalAlignment`).

---

## 3. طراحی API (قبل از پیاده‌سازی)

Base prefix proposal (consistent with `/api/companies/:companyId/...`):

`companyId` from route; all queries scoped by `companyId`; profile/definition cross-check via composite FK.

| Method | Endpoint | کاربرد | دسترسی (V1) | Service |
|--------|----------|--------|-------------|---------|
| GET | `/api/companies/:companyId/entity-profiles/:profileId/goal-definitions` | لیست تعاریف یک نسخه پروفایل | `COMPANY_ADMIN` (+ future scope 15.3) | `listGoalDefinitions` |
| POST | same | ایجاد تعریف روی پروفایل `DRAFT` |同上 | `createGoalDefinition` |
| GET | `/api/companies/:companyId/goal-definitions/:id` | جزئیات |同上 | `getGoalDefinition` |
| PATCH | same | ویرایش فقط در وضعیت‌های مجاز |同上 | `updateGoalDefinition` |
| DELETE | same | حذف فقط `DRAFT` / بدون وابستگی |同上 | `deleteGoalDefinition` |
| POST | `/api/companies/:companyId/goal-definitions/:id/approve` | تأیید خط (بدون Apply کل پروفایل) |同上 | `approveGoalDefinition` |
| GET | `/api/companies/:companyId/goal-definitions/:id/alignments` | یال‌های ورودی/خروجی |同上 | `listAlignmentsForDefinition` |
| POST | `/api/companies/:companyId/goal-alignments` | ایجاد ارتباط |同上 | `createGoalAlignment` |
| DELETE | `/api/companies/:companyId/goal-alignments/:id` | حذف یال |同上 | `deleteGoalAlignment` |
| PATCH | `/api/companies/:companyId/performance-goals/:id` | **فقط** `goalDefinitionId` (+ snapshot side effect) | HR/Admin + tenant | `linkOperationalGoalToDefinition` |

**عمداً ایجاد نمی‌شود:** CRUD کامل `PerformanceGoal` if absent today (out of minimal scope unless existing module found).

### 3.1 Validation highlights

| Rule | Error (pattern) |
|------|------------------|
| Profile `companyId` ≠ route `companyId` | 400 tenant |
| Profile not found | 404 |
| Create/update on non-`DRAFT` profile (policy) | 409 |
| Alignment creates cycle | 400 `GOAL_ALIGNMENT_CYCLE` |
| Same company on both definition ends | 400 |
| Employee scope: employee cannot PATCH own approved AI definition | 403 (`§1.2`) — needs actor context (**15.9**) |
| Idempotent alignment duplicate | 409 unique |

### 3.2 Response shape

Follow existing Fastify modules: `{ data: ... }` or project standard (verify in `job.controller.js` before coding).

---

## 4. Migration & `database_constraints.sql`

1. New migration `phase3_performance_goal_definitions`:
   - Tables + enums + composite FKs
   - Alter `performance_goals` add `goal_definition_id`, `definition_snapshot`
2. `database_constraints.sql`:
   - Alignment cycle trigger (mirror department tree guard)
   - Catalog entries for new indexes/constraints
   - `IF NOT EXISTS` / guarded blocks like Phase 2.1

**No** change to `EmployeeProfile`, junction competency uniques, or replace-competencies APIs.

---

## 5. تست‌های اجباری (فاز ۳)

| Suite | Cases |
|-------|--------|
| Service unit | CRUD, profile status guard, tenant mismatch |
| Alignment | VERTICAL/HORIZONTAL, duplicate edge, cycle rejection |
| Link operational goal | snapshot populated; definition change does not alter snapshot |
| Auth | unauthenticated 401; wrong company 403/404 |
| Tenant | cross-company profileId rejected |
| SQL integration | alignment cycle trigger (with `DATABASE_URL`) |
| Regression | `position-assignment` dependency counts still pass |

---

## 6. Open issues (بدون تصمیم‌سازی جعلی)

| ID | Topic |
|----|--------|
| P3-D1 | Partial unique on active definition title per profile |
| P3-D2 | `PositionResponsibility` junction in Phase 3 vs later |
| P3-D3 | Full RBAC for department/position managers (**15.1**, **15.3**, **15.9**) — V1 may ship `COMPANY_ADMIN` only with documented gap |
| P3-D4 | Approve definition without `EntityProfile` Apply — is single-line `ACTIVE` allowed on `DRAFT` profile? |
| P3-D5 | `PerformanceGoal` PATCH route: greenfield vs Phase 7-only service |

Add to `BUSINESS_RULES_PHASE1.md` §15 when implementation starts.

---

## 7. گزارش پایان فاز (قالب — پس از پیاده‌سازی)

Per `text.txt` §521–532 و §603–612:

- فایل‌های بررسی‌شده: §1
- فایل‌های ایجاد/تغییر: module `goal-definitions/`, migration, SQL, tests
- Migrationها / Constraintها: §4
- APIهای جدید: §3
- تست‌ها و خروجی واقعی `node --test`
- ریسک‌های باقی‌مانده: §6
- تصمیم‌های فاز بعد: Apply (profile), Phase 7 cycle bootstrap, Phase 5 department API

---

## 8. ترتیب پیشنهادی پیاده‌سازی

1. Prisma + migration + `database_constraints.sql` (alignment cycle)
2. `goal-definition.validation.js` + service (no route until service tests pass)
3. Routes + TypeBox schemas + `companyAdmin` / context
4. Operational goal link service + optional PATCH route
5. Integration tests + full regression
6. `docs/PHASE_3_CHANGE_REPORT.md`

**Gate:** تأیید شما پس از این سند — سپس کدنویسی طبق §8 و بدون ورود به Phase 4.