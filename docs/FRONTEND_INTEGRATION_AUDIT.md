# Backend–Frontend Integration Audit

**Generated from:** repository state at `e:\hr\backend` + sibling `e:\hr\frontend`  
**Rules:** No code or database changes were made to produce this document. Claims below reference `src/app.js`, route modules, Prisma schema, and frontend `src/` unless marked **پیشنهادی / وجود ندارد**.

---

## 1. Executive summary (مدیریتی)

این پروژه یک **بک‌اند Fastify + Prisma (PostgreSQL)** و یک **فرانت React (Vite) + TanStack Query** است. منطق محصول: ماتریس HR پنج‌سطحی (Company → Department → Position → Job → Employee) با **انتظارات نسخه‌دار** (`EntityProfile` + junction)، **merge شایستگی** (direct + propagation)، **resolve پروفایل کارمند**، **ارزیابی + snapshot**، و **ثبت شخصی** جدا (`/api/me/profile/person`).

**وضعیت اتصال فرانت امروز:** فرانت عمدتاً **لایه قدیمی/عملیاتی** را پوشش می‌دهد (پروفایل شرکت، بانک شایستگی، پست/شغل CRUD، شایستگی مستقیم روی پست/شغل با `PUT .../competencies`، کارمندان، پروفایل شخص employee). **هسته ماتریس** (واحدها، entity-profile، submit/apply، propagation، profile-resolution، effective، انتساب admin، ارزیابی، audit، RBAC UI) در فرانت **متصل نیست**.

**پاسخ API یکسان:** `{ success, message, data }` (موفق)؛ خطا: `success: false`, `message`, اختیاری `code`, `details` / `errors`.

**Blockerهای اصلی برای UI یکپارچه:**

| ID | Blocker |
|----|---------|
| B-1 | دو خانواده مسیر: **`/api/company/*`** (tenant از session / resolve) در مقابل **`/api/companies/:companyId/*`** (tenant از URL). چندشرکتی روی legacy → `409 COMPANY_CONTEXT_AMBIGUOUS`. |
| B-2 | فرانت همزمان از هر دو استفاده می‌کند (مثلاً competencies با `companyId`، positions/jobs با `/company/...`). |
| B-3 | مسیر **legacy** `PUT /api/company/positions|jobs/:id/competencies` junction را مستقیم عوض می‌کند؛ مسیر **ماتریس** `entity-profiles` + submit/apply برای resolution لازم است — فرانت فقط legacy را برای پست/شغل دارد. |
| B-4 | `GET /api/auth/me` فقط **`companyRoles`** می‌دهد؛ **لیست permission** برای UI شرطی نیست. فرانت فقط `COMPANY_ADMIN` / `EMPLOYEE` / `SUPER_ADMIN` چک می‌کند. |
| B-5 | **Competency Expectation Override** (Phase 12) — فقط spec؛ **API وجود ندارد**. |
| B-6 | **AiRun** در schema هست؛ **route عمومی AI در `app.js` ثبت نشده**. |
| B-7 | داشبورد فرانت (`/`) **خالی**؛ API تجمیعی «وضعیت راه‌انداز» **وجود ندارد** (فرانت باید چند GET ترکیب کند). |

---

## 2. Project architecture

### 2.1 Backend layout (`e:\hr\backend`)

```
src/
  app.js                 # Route registration
  plugins/               # prisma, jwt, cookie, auth, cors, ...
  middleware/            # tenant gate, org permissions, validate
  modules/               # domain routes → controllers → services
  utils/response.js      # success / created envelope
prisma/schema.prisma
prisma/migrations/       # 14 migrations (+ lock)
docs/                    # phase docs, playbooks
tests/                   # node:test suites
```

**Registered route prefixes** (from `src/app.js`):

| Prefix | Module area |
|--------|-------------|
| `GET /health` | Health |
| `/api/auth` | Authentication |
| `/api/admin/companies` | Super Admin companies |
| `/api/company` | Company profile (legacy tenant) |
| `/api/company/competency-categories` | Categories |
| `/api/company/competencies/:id/levels` | Levels per competency |
| `/api/company/positions` | Positions (+ junction competencies) |
| `/api/company/jobs` | Jobs (+ junction competencies) |
| `/api/company/position-assignments` | Assignment correct/cancel/work-dept (legacy) |
| `/api/companies/:companyId/employees` | Employees |
| `/api/companies/:companyId/competencies` | Competency CRUD |
| `/api/me/profile/person` | Employee self profile |
| `/api/companies/:companyId` | Departments, goals, entity-profiles, RBAC, resolve, evaluations, P–J, admin assignments, propagation, effective, audit |

### 2.2 Frontend layout (`e:\hr\frontend`)

- **Stack:** React 19, Vite 8, TypeScript, TanStack Query, Axios (`withCredentials`), Tailwind 4, React Router 8.
- **API client:** `src/lib/api.ts` — base `VITE_API_BASE_URL` (default `http://localhost:4000`), cookie JWT refresh on 401.
- **Routes** (`src/routes.jsx`): `/`, `/login`, `/profile`, `/users`, `/users/new`, `/competencies`, `/jobs`, `/positions`, super-admin `/admin/*`.
- **Roles in UI:** `hasAnyRole` on `user.companyRoles[].role.code` — not permission catalog.

### 2.3 Authentication

| Mechanism | Detail |
|-----------|--------|
| Login | `POST /api/auth/login` — body: `identifier`, `password` — sets cookies via `setAuthCookies` |
| Session | `GET /api/auth/me` — returns `user` with `companyRoles[]` |
| Refresh | `POST /api/auth/refresh` (cookie) |
| Logout | `POST /api/auth/logout` |
| Route guard | `fastify.authenticate` on protected APIs |

### 2.4 Authorization patterns (دو لایه)

1. **`/api/companies/:companyId/*`** — `requireGoalDefinitionTenantGate`: user must have `UserCompanyRole` or `UserPositionScope` for `companyId` + active company (`assertTenantCompanyGate`).
2. **Service-level** — `assertGoalDefinitionActor`, department scopes, evaluation auth, propagation permissions, etc.
3. **`/api/company/*`** — `resolveCompanyTenantContext`: exactly one active tenant; else `403` or `409`.
4. **`requireOrganizationPermission(code)`** — on many legacy org routes + some company-scoped routes (effective, propagation).
5. **`COMPANY_ADMIN`** — implicit all assignable permissions via `userHasPermission` in services.
6. **RBAC roles API** — `assertCompanyAdmin` only (custom roles).

**نکته:** `PositionPermission` model exists; **not used in authorization helpers** (only dependency count on position delete) — open product gap.

---

## 3. API catalog (موجود در کد)

Legend: **Auth** = preHandlers; **Perm** = catalog code or note. Response envelope unless noted.

### 3.1 Health & Auth

| Method | Path | Function | Input (schema) | Auth | Perm / notes |
|--------|------|----------|----------------|------|----------------|
| GET | `/health` | Liveness | — | Public | `{ status: "ok" }` — not wrapped |
| POST | `/api/auth/login` | Login | `identifier`, `password` | Public | Rate limit; cookies |
| POST | `/api/auth/refresh` | Refresh token | cookie | Cookie | |
| POST | `/api/auth/logout` | Logout | cookie | Cookie | |
| GET | `/api/auth/me` | Current user | — | JWT | `data.user` + `companyRoles` |
| PATCH | `/api/auth/me/profile` | Super admin profile | names, email, password | JWT | Super admin only (service) |
| PATCH | `/api/auth/me/username` | Change username | schema in route | JWT | |
| POST | `/api/auth/me/password` | Change password | schema in route | JWT | |

**Frontend:** متصل (login, logout, me, super-admin profile).

### 3.2 Super Admin — Companies (`/api/admin/companies`)

| Method | Path | Notes |
|--------|------|--------|
| GET | `/` | List companies |
| POST | `/` | Create |
| GET | `/:id` | Detail |
| PATCH | `/:id` | Update |
| POST | `/:id/users` | Company user |
| DELETE | `/:id` | Delete |
| PATCH | `/:id/status` | Active flag |

**Auth:** `fastify.authenticate` + super admin in service.  
**Frontend:** متصل (`SuperAdminCompaniesPage`).

### 3.3 Company profile (legacy tenant)

| Method | Path | Body highlights | Auth | Perm |
|--------|------|-----------------|------|------|
| GET | `/api/company/profile` | — | JWT + resolve tenant | `company_profile.read` |
| PATCH | `/api/company/profile` | name, mission, vision, kpi, strategicGoals, … | JWT + tenant | `company_profile.write` |

**Frontend:** متصل (`CompanyProfileForm`, person profile query).

### 3.4 Competency catalog

| Method | Path | Auth | Perm |
|--------|------|------|------|
| GET/POST/PATCH/DELETE | `/api/company/competency-categories` | JWT + tenant | categories read/write |
| GET/POST/PATCH/DELETE | `/api/companies/:companyId/competencies` | JWT + tenant gate | competencies read/write |
| GET/POST/PATCH/DELETE | `/api/company/competencies/:id/levels` | JWT; tenant from competency id | competencies read/write |

**Frontend:** متصل (categories + bank use mixed paths; levels use `/company/competencies/:id/levels`).

### 3.5 Positions & Jobs (legacy + junction)

| Method | Path | Notes | Perm |
|--------|------|-------|------|
| GET/POST/PATCH/DELETE | `/api/company/positions` | CRUD | positions read/write |
| GET/PUT | `/api/company/positions/:id/competencies` | **Direct junction replace** (not entity-profile workflow) | positions read/write |
| GET/POST/PATCH/DELETE | `/api/company/jobs` | CRUD | jobs read/write |
| GET/PUT | `/api/company/jobs/:id/competencies` | Direct junction | jobs read/write |

**Frontend:** متصل CRUD + `CompetencyRequirementsPanel` (PUT competencies).

### 3.6 Departments & org levels (`/api/companies/:companyId`)

| Method | Path | Notes |
|--------|------|--------|
| GET/POST | `/departments` | pagination, parentId, search |
| GET/PATCH/DELETE | `/departments/:id` | |
| PUT | `/departments/:id/manager` | `managerPositionId` |
| GET | `/departments/:id/manager` | optional `asOfDate` |
| GET/POST/PATCH/DELETE | `/department-organizational-levels` | unit “سطح سازمانی” |

**Auth:** tenant gate; service: `departments.*` permissions.  
**Frontend:** **متصل نیست.**

### 3.7 Position–Job requirements (Phase 10)

| Method | Path | Body / query |
|--------|------|----------------|
| GET | `/position-job-requirements` | `positionId`, `jobId`, `asOfDate`, `includeHistory` |
| POST | `/position-job-requirements` | `positionId`, `jobId`, `validFrom`, `validTo`, … |
| PATCH | `/:linkId` | temporal + fields |
| POST | `/:linkId/end` | `validTo` |
| DELETE | `/:linkId` | soft end (body `validTo`) |

**Auth:** tenant gate; service checks `positions.read/write`.  
**Frontend:** **متصل نیست.**

### 3.8 Employees

| Method | Path | Perm |
|--------|------|------|
| GET | `/api/companies/:companyId/employees` | `employees.read` |
| POST | `/` | person + user + optional employee | `employees.write` |
| PATCH | `/:employeeId/username` | `employees.write` |
| PATCH | `/:employeeId/password` | `employees.write` |

**Frontend:** متصل (list, create, credentials).

### 3.9 Admin assignments (`/api/companies/:companyId/employees/...`)

| Method | Path |
|--------|------|
| GET/POST | `/:employeeId/position-assignments` |
| PATCH/POST end | `/:employeeId/position-assignments/:assignmentId` |
| GET/POST | `/:employeeId/job-assignments` |
| PATCH/POST end | `/:employeeId/job-assignments/:assignmentId` |

**Auth:** tenant gate; permissions in assignment services (`employees.write`, etc.).  
**Frontend:** **متصل نیست** (employee self-service uses `/me/profile/person/...` only).

### 3.10 Legacy position-assignment ops

| Method | Path |
|--------|------|
| POST | `/api/company/position-assignments/:assignmentId/correct` |
| POST | `.../cancel` |
| DELETE | `...` |
| PATCH | `.../work-department` |

**Frontend:** partial on profile page (`PositionAssignmentActions`, work-department).

### 3.11 Entity profiles (expectations versioning)

Base: `/api/companies/:companyId`

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/entity-profiles` | Create DRAFT; scope + owner ids |
| GET | `/entity-profiles` | List by scope + owner query |
| GET | `/entity-profiles/compare?left&right` | Compare competency versions |
| GET | `/entity-profiles/:profileId/competency-lines` | List lines |
| PUT | `/entity-profiles/:profileId/competency-lines` | Replace DRAFT lines |
| POST | `/entity-profiles/:profileId/competency-section/submit` | |
| POST | `/entity-profiles/:profileId/competency-section/reject` | |
| POST | `/entity-profiles/:profileId/apply` | Activate; optional `aiRunId` |

**Auth:** tenant gate; create uses `assertEntityProfileCreateActor`; mutations use goal-definition actor in services.  
**Frontend:** **متصل نیست.**

### 3.12 Goal definitions & alignments

| Method | Path |
|--------|------|
| GET/POST | `/entity-profiles/:profileId/goal-definitions` |
| GET/PATCH/DELETE | `/goal-definitions/:id` |
| POST | `/goal-definitions/:id/approve` |
| GET | `/goal-definitions/:id/alignments` |
| POST | `/goal-alignments` |
| DELETE | `/goal-alignments/:id` |
| PATCH | `/performance-goals/:id` | link operational goal |

**Frontend:** **متصل نیست.**

### 3.13 Competency propagation (PD-INH)

Under `/api/companies/:companyId/departments/:departmentId`

| Method | Path | Perm |
|--------|------|------|
| GET | `/competency-propagations` | `competency.propagation.read` |
| POST | `/competency-propagations` | write |
| PATCH | `.../:propagationId` | write |
| POST | `.../:propagationId/cancel` | write |
| POST | `/competency-propagations/preview` | read |
| GET | `/competency-propagations/positions` | read |

**Frontend:** **متصل نیست.**

### 3.14 Effective competencies

| Method | Path | Query | Perm |
|--------|------|-------|------|
| GET | `/positions/:positionId/effective-competencies` | `asOfDate` | `competency.effective.read` |
| GET | `/employees/:employeeId/effective-competencies` | `asOfDate` | same |

**Frontend:** **متصل نیست.**

### 3.15 Profile resolution

| Method | Path | Query |
|--------|------|-------|
| GET | `/employees/:employeeId/profile-resolution` | `asOfDate` |
| GET | `/employees/:employeeId/profile-org-alignment` | `asOfDate` |

**Output (service):** `context`, `entityProfiles`, `goals`, `competencies` (merged + `provenance`), `employeeHumanInput`.  
**Auth:** actor checks in `profile-resolution.authorization.js` (admin / employee self / read permission).  
**Frontend:** **متصل نیست.**

### 3.16 Employee competencies (formal assessment)

Prefix: `/api/companies/:companyId/employee-competencies`

| Method | Path |
|--------|------|
| GET | `/` | filter `employeeId`, status |
| POST | `/assessments` |
| POST | `/:employeeCompetencyId/approve` |
| POST | `/:employeeCompetencyId/reject` |

**Frontend:** **متصل نیست.**

### 3.17 Evaluations & snapshot

| Method | Path |
|--------|------|
| GET/POST | `/evaluation-cycles` |
| GET/PATCH/POST cancel | `/evaluation-cycles/:cycleId` |
| POST | `/evaluation-cycles/:cycleId/assignments` |
| GET/PATCH/POST cancel | `/evaluation-assignments/:assignmentId` |
| POST | `/evaluation-assignments/:assignmentId/profile-snapshot` | `asOfDate`, `force`, `bootstrapGoals`, `allowNotApplicableSnapshot` |

**Frontend:** **متصل نیست.**

### 3.18 RBAC (company admin)

| Method | Path |
|--------|------|
| GET | `/permissions` |
| GET/POST | `/roles` |
| PUT | `/roles/:roleId/permissions` |

**Frontend:** **متصل نیست.**

### 3.19 Audit

| Method | Path | Query filters |
|--------|------|----------------|
| GET | `/audit-logs` | entityType, entityId, actor, action, dates, cursor |

**Service:** `organization.audit.read`.  
**Frontend:** **متصل نیست.**

### 3.20 Person profile (employee self)

Prefix: `/api/me/profile/person`

Sub-routes (authenticated; employee inferred from user):

| Area | Methods (representative) |
|------|--------------------------|
| basic | GET/PATCH `/basic` |
| performance | GET/PATCH `/performance` |
| competencies | GET/PATCH `/competencies` |
| jobs | GET/POST/PATCH assignments |
| positions | GET/POST/PATCH assignments, performance/competencies on assignment |

**Frontend:** متصل (`ProfilePage`, person sections).

---

## 4. APIs پیشنهادی / موجود نیست

| Capability | Status |
|------------|--------|
| Competency expectation override (EXCLUDE/LEVEL) | **Spec only** — `docs/PHASE_12_COMPETENCY_OVERRIDE_SPEC.md` |
| Public AI run / apply HTTP | **No routes** in `app.js` (AiRun model exists) |
| Setup wizard aggregation (single onboarding status) | **Not implemented** |
| `GET /api/auth/me` permissions array | **Not implemented** |
| PositionPermission grant API | **Not implemented** |
| Bulk import / export matrix | **Not implemented** |

---

## 5. Data model (خلاصه مبتنی بر `schema.prisma`)

### 5.1 Core org

| Entity | Key fields / relations |
|--------|------------------------|
| `Company` | `isActive`, strategic text fields |
| `Department` | `parentId`, `managerPositionId`, `organizationalLevelId` — composite FK `(id, companyId)` |
| `Position` | `departmentId`, managerial flags — FK to company |
| `Job` | independent of position tree |
| `PositionJobRequirement` | `validFrom`, `validTo` (temporal link) |
| `Employee` | links `Person`, `User` |
| `EmployeePositionAssignment` | `isPrimary`, `workDepartmentId`, dates, status |
| `EmployeeJobAssignment` | primary job, dates, status |

### 5.2 Expectations vs assessment vs human input

| Layer | Models | Used in resolution? |
|-------|--------|---------------------|
| Versioned org expectations | `EntityProfile`, junctions (`Company/Department/Position/Job/PersonCompetency`), `DepartmentCompetencyPropagation` | Yes (ACTIVE lines + propagation) |
| Formal assessment | `EmployeeCompetency` | No (separate API) |
| Human self profile | `EmployeeProfile`, `ProfileSection`, entries | Compared in `profile-org-alignment`; partial in resolve as `employeeHumanInput` |

### 5.3 Goals & evaluation

- `PerformanceGoalDefinition`, `GoalAlignment` — on entity profiles.
- `EvaluationCycle`, `EvaluationAssignment` — snapshot JSON on capture.

### 5.4 Tenant isolation

- Widespread composite FKs `(childId, companyId)` → parent.
- APIs require matching `companyId` in path or resolved tenant for `/api/company/*`.

### 5.5 Migrations (local ledger)

14 migration folders under `prisma/migrations` (init through Phase 11 audit). Audit document does not assume production DB state.

---

## 6. Core workflows (جریان واقعی در کد)

### 6.1 راه‌اندازی شرکت (logical order)

1. Company profile (`/api/company/profile` or admin create company).
2. Competency categories + competencies + levels.
3. Departments (+ optional org levels).
4. Jobs, Positions, PositionJobRequirement links.
5. Employees + **admin** position/job assignments (`workDepartmentId` on position assignment).
6. Per-scope `EntityProfile` DRAFT → goal definitions (optional approve) → competency lines → submit → apply ACTIVE.
7. Optional: department competency propagation (ACTIVE department profile).
8. Verify: `profile-resolution` or `effective-competencies` for an employee.

**Frontend today:** steps 1, 2 (partial), 4 (without P–J), 5 (create only — no admin assignments API UI), self-service assignments on `/me` only. Steps 3, 6–8 **missing**.

### 6.2 Submit / Apply نسخه

- Competency section: DRAFT/PENDING → submit → approve path via `apply` on profile (supersedes prior ACTIVE same owner).
- Junction lines tied to profile versions; resolution uses `effectiveCompetencyLineWhere` (ACTIVE profile or legacy null profile).

### 6.3 Propagation

- Create propagation from department `sourceProfileId` → match positions → INHERITED contributions at resolve time with `propagationId`.

### 6.4 Profile resolution

- Load assignments for `asOfDate` (Phase 11 historical).
- Owner descriptors → direct junction loads + propagation → `mergeCompetencyContributions` (MAX_LEVEL) → goals + human input.

### 6.5 Evaluation snapshot

- `POST .../profile-snapshot` locks assignment, resolves in transaction, stores versioned JSON (immutable unless `force`).

---

## 7. Frontend page matrix (صفحه → API)

| UI page / area (فعلی یا پیشنهاد v1) | APIs required | Frontend status |
|-------------------------------------|---------------|-----------------|
| Login | `POST /auth/login`, `GET /auth/me` | **Done** |
| Dashboard / onboarding | Multiple GETs or future aggregate | **Empty UI; no API** |
| Company settings | `GET/PATCH /company/profile` | **Done** |
| Competency bank | categories, `/companies/:id/competencies`, levels | **Done** |
| Positions / Jobs list | `/company/positions`, `/company/jobs` | **Done** |
| Position/Job competency panel | `GET/PUT .../competencies` (legacy) | **Done** — not matrix path |
| Users / employees | `/companies/:id/employees` | **Done** |
| Employee create | `POST .../employees` | **Done** |
| Profile (person) | `/me/profile/person/*` | **Done** |
| Organization tree | `/companies/:id/departments` (+ levels) | **Missing** |
| P–J links UI | `position-job-requirements` | **Missing** |
| Admin assignments UI | `.../position-assignments`, `job-assignments` | **Missing** |
| Expectations (5 scopes) | `entity-profiles` CRUD workflow | **Missing** |
| Goals on profile | `goal-definitions`, alignments | **Missing** |
| Propagation | `competency-propagations/*` | **Missing** |
| Employee profile (admin) | `profile-resolution`, `effective-competencies` | **Missing** |
| Formal assessment | `employee-competencies` | **Missing** |
| Evaluations | `evaluation-cycles`, assignments, snapshot | **Missing** |
| Roles | `/permissions`, `/roles` | **Missing** |
| Audit | `GET /audit-logs` | **Missing** |

---

## 8. Gaps & frontend integration issues

### 8.1 Ready to wire (backend complete; UI absent)

Entity profiles, departments, admin assignments, P–J temporal, propagation, effective, profile-resolution, evaluations, employee-competencies, audit, RBAC.

### 8.2 Contract / UX mismatches

| Issue | Impact on UI |
|-------|----------------|
| Legacy PUT competencies on position/job | Data may **not** enter entity-profile resolution the same way as applied profile lines — UI must choose **one** model or explain two paths. |
| `PersonCompetency` vs employee assessment | Different tables; do not merge in one grid. |
| `profile-resolution` default `asOfDate` = today (server) | UI should expose advanced historical query consistently. |
| Effective routes need `competency.effective.read` | COMPANY_ADMIN OK; custom roles need grant. |
| Propagation/effective use `requireOrganizationPermission` + tenant gate | Ensure `request.auth.companyId` set when calling from frontend — prefer explicit `/companies/:companyId` always. |

### 8.3 Recommended frontend fixes (no backend change required)

1. **Tenant helper:** `useCompanyId()` from `auth/me` → single selected company; pass to **all** calls; migrate `/api/company/*` to `/api/companies/:companyId` wrappers where equivalents exist (employees, competencies already use id).
2. **Deprecate in UI:** direct position/job competency PUT for “matrix expectations” screens — use entity-profile workflow instead; keep legacy only if product needs quick junction edit.
3. **Permissions:** hide menu items by attempting lightweight probe or add backend `GET /me/permissions?companyId=` (future); interim: COMPANY_ADMIN sees all.
4. **Dashboard:** implement client-side checklist using staged GETs (profile, competencies count, departments count, employees, entity-profiles ACTIVE count, one profile-resolution).

### 8.4 Backend gaps affecting UI (need backend later)

- Phase 12 overrides.
- AI HTTP pipeline.
- Optional onboarding aggregate endpoint.
- Permissions on `/auth/me`.

---

## 9. Suggested frontend build order (وابستگی واقعی)

| Phase | Deliverable | APIs |
|-------|-------------|------|
| F0 | `companyId` context + error envelope | auth/me |
| F1 | Company profile + competency bank (refactor paths) | existing |
| F2 | Departments + org levels UI | departments/* |
| F3 | Positions/Jobs + P–J tab | company positions/jobs + position-job-requirements |
| F4 | Employees + admin assignment wizard | employees + assignment admin |
| F5 | Entity profile: one scope (DEPARTMENT) full workflow | entity-profiles + competency-lines |
| F6 | Employee admin view: profile-resolution + why drawer | profile-resolution |
| F7 | Remaining scopes + propagation + effective | propagation + effective |
| F8 | Goals on profiles | goal-definitions |
| F9 | Evaluations + snapshot | evaluation-* |
| F10 | RBAC + audit | roles + audit-logs |
| F11 | Employee portal polish | me/* + read-only resolve self |

---

## 10. Module readiness table

| Module | Backend API | Validation / schema | Auth | Frontend connected | Notes |
|--------|-------------|---------------------|------|-------------------|-------|
| Auth | ✅ | ✅ | ✅ | ✅ | |
| Super Admin companies | ✅ | ✅ | ✅ | ✅ | |
| Company profile | ✅ | ✅ | ✅ | ✅ | legacy `/company` |
| Competency categories | ✅ | ✅ | ✅ | ✅ | |
| Competencies (tenant) | ✅ | ✅ | ✅ | ✅ | |
| Competency levels | ✅ | ✅ | ✅ | ✅ | via competency id path |
| Departments | ✅ | ✅ | ✅ | ❌ | |
| Org levels | ✅ | ✅ | ✅ | ❌ | |
| Positions CRUD | ✅ | ✅ | ✅ | ✅ | |
| Jobs CRUD | ✅ | ✅ | ✅ | ✅ | |
| Position/Job junction PUT | ✅ | ✅ | ✅ | ✅ | legacy, not matrix |
| Position–Job temporal | ✅ | ✅ | ✅ | ❌ | Phase 10 |
| Employees | ✅ | ✅ | ✅ | ✅ | |
| Admin assignments | ✅ | ✅ | ✅ | ❌ | |
| Legacy position-assignment ops | ✅ | ✅ | ✅ | partial | work-dept, correct/cancel |
| Entity profiles | ✅ | ✅ | ✅ | ❌ | core matrix |
| Goals & alignments | ✅ | ✅ | ✅ | ❌ | |
| Propagation | ✅ | ✅ | ✅ | ❌ | |
| Effective competencies | ✅ | ✅ | ✅ | ❌ | |
| Profile resolution | ✅ | ✅ | ✅ | ❌ | |
| Employee competencies | ✅ | ✅ | ✅ | ❌ | |
| Evaluations / snapshot | ✅ | ✅ | ✅ | ❌ | |
| RBAC roles | ✅ | ✅ | ✅ | ❌ | |
| Audit log | ✅ | ✅ | ✅ | ❌ | |
| Person profile (`/me`) | ✅ | ✅ | ✅ | ✅ | |
| Competency override | ❌ | — | — | ❌ | spec only |
| AI runs (HTTP) | ❌ | — | — | ❌ | |

---

## 11. Blockers summary

| Priority | Item | Mitigation |
|----------|------|------------|
| P0 | Dual API tenant families | Standardize on `/api/companies/:companyId` in new UI; central `companyId` in frontend |
| P0 | Legacy vs entity-profile competencies | Product choice; document in UI copy; implement entity-profile for “expectations” |
| P1 | No resolution UI | Build employee detail on `profile-resolution` before evaluation |
| P1 | No departments / workDepartment admin | Blocks correct propagation and resolve |
| P2 | No permissions in me | Role-based menu until API extended |
| P2 | Override / AI | Out of scope until backend phases |

---

## 12. References (in repo)

- `docs/MATRIX_COMPLETION_PLAYBOOK.md` — manual matrix API catalog  
- `docs/COMPETENCY_RESOLUTION_ARCHITECTURE.md` — merge & propagation  
- `docs/PHASE_9_BACKEND_AUDIT_REPORT.md` — auth gaps  
- `docs/PHASE_12_COMPETENCY_OVERRIDE_SPEC.md` — not implemented  
- `src/app.js` — source of truth for routes  
- `e:\hr\frontend\src\routes.jsx` — current UI surface  

---

*End of audit. No application code or database was modified.*