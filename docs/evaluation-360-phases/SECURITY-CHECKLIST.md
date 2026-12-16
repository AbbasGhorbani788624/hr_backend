# Evaluation 360 — Security checklist (IDOR / tenant)

## Tenant gate

- [ ] All `/api/companies/:companyId/evaluation*` routes use JWT + `evaluationTenantGate`.
- [ ] External routes use token scoped to `assignmentId` only (`/api/evaluation/external/...`).
- [ ] `companyId` in URL matches assignment/contact/grant rows on every external call.

## Party access

- [ ] Evaluatee cannot `GET` final form for PEER/BOTTOM_UP/INTERNAL/EXTERNAL assignments (`FORBIDDEN`).
- [ ] Evaluatee cannot submit final form when submitter is evaluator.
- [ ] External-only assignments reject internal final-form submit (`EXTERNAL_SUBMITTER_REQUIRED`).
- [ ] Interaction raw content never returned to counterpart (only `counterpartMessage`).
- [ ] Evaluatee `GET /result` only when `PUBLISHED` (`EVALUATION_RESULT_NOT_PUBLISHED` otherwise).

## Cross-tenant

- [ ] Composite FKs `(id, company_id)` on evaluation child tables.
- [ ] `enforce_actor_company_access` triggers on evaluation actor columns (migration phase 9).

## Company admin (evaluation management)

- [ ] Cycle, template, assignment admin, analysis run, publish, cron processors: **COMPANY_ADMIN** of `companyId` only (`requireCompanyAdmin` + `assertCompanyAdmin`).
- [ ] Delegated `evaluation.*` permissions do **not** grant company-wide assignment/form/analysis access.

## Cron / admin jobs

- [ ] No in-process cron package; ops call HTTP `POST /evaluation/process-phase-schedule` per company.
- [ ] `process-phase-schedule` and `process-*-expirations` require company admin (not employees / HR delegates).
- [ ] Notifications target company admins only for same `companyId`.

## Regression

```powershell
cd backend
node --test tests/evaluation*.test.js
```