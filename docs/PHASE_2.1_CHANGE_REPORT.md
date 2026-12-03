# Phase 2.1 — Change report (Entity Profile infrastructure hardening)

**Date:** 2025-12-03  
**Scope:** Idempotency, ownership validation, tenant integrity, SQL sync, state-machine design, tests. **No** Apply, APIs, or junction versioning.

---

## 1. Idempotency (`createAiRun`)

| Behavior | Implementation |
|----------|----------------|
| Same `companyId` + `idempotencyKey` | Pre-read inside `$transaction`; return existing row if `inputHash` matches |
| Different payload, same key | `409` / `AI_RUN_IDEMPOTENCY_CONFLICT` via `assertAiRunIdempotentPayload` |
| Concurrent double-insert | Catch Prisma `P2002`, re-fetch winner, same hash check |
| No idempotency key | Direct insert (no dedup) |

**Files:** `src/modules/entity-profile/entity-profile.service.js`, `entity-profile.validation.js`

---

## 2. Profile ownership validation

When `entityProfileId` is set:

- Profile must exist for `(id, companyId)`
- `companyId`, `scope`, and all owner FK fields must match the run payload
- Errors: `ENTITY_PROFILE_NOT_FOUND`, `ENTITY_PROFILE_COMPANY_MISMATCH`, `ENTITY_PROFILE_SCOPE_MISMATCH`, `ENTITY_PROFILE_OWNER_MISMATCH`

---

## 3. Section tenant integrity

- **DB:** Phase 2 migration already defines composite FK `entity_profile_sections (profile_id, company_id) → entity_profiles (id, company_id)`.
- **Prisma:** `EntityProfileSection.profile` uses `@@unique([id, companyId])` on parent; comment added in `schema.prisma`.
- **New migration:** Not required.

---

## 4. `database_constraints.sql` synchronization

Added idempotent `CREATE UNIQUE INDEX IF NOT EXISTS` for:

- `entity_profiles_owner_version_key` (NULLS NOT DISTINCT)
- `ai_runs_idempotency_key` (partial)
- Five `entity_profiles_active_*_key` partial uniques

Catalog `VALUES` extended with matching `('I', indexname, pg_get_indexdef-style)` entries for preflight checks.

Re-running the script should not create duplicate constraints (IF NOT EXISTS + existing CHECK guards).

---

## 5. State machines (design only)

**Doc:** `docs/ENTITY_PROFILE_STATE_MACHINES.md`

- Allowed / disallowed transitions for `AiRun`, `EntityProfile`, `EntityProfileSection`
- ACTIVE / approval / `approvedAt` / `approvedById` as **design**; open items flagged as `SM-*` (no invented product rules)
- Cross-rule: `COMPLETED` AiRun ≠ `ACTIVE` profile; Apply remains a future transactional phase

---

## 6. Tests

| File | Coverage |
|------|-----------|
| `tests/entity-profile.hardening.test.js` | Idempotency hash conflict, P2002 recovery, profile link mismatch, validation helpers |
| `tests/entity-profile.hardening.test.js` (integration) | Phase 2 indexes on DB; section `company_id` FK mismatch → `P2003` — **requires `DATABASE_URL`** |
| `tests/entity-profile.validation.test.js` | Updated `createAiRun` mock for `$transaction` + `inputHash` |

**Run (local, no DB):** `node --test tests/entity-profile*.js` → 11 pass, 2 skip (no `DATABASE_URL`).

**Full suite:** 103 pass / **1 fail** / 2 skip — failure is pre-existing `person-job-profile.test.js` (`proficiencyLevel` always present in response); **outside Phase 2.1 scope**.

---

## 7. Phase 3 readiness

| Area | Status |
|------|--------|
| Schema + partial uniques + idempotency index | Ready |
| Service hardening (idempotency + link validation) | Ready |
| SQL constraints script parity with migration | Ready (verify catalog against live DB in CI/staging with `DATABASE_URL`) |
| State transition enforcement / Apply | **Not implemented** — by plan |
| Open product decisions | `ENTITY_PROFILE_STATE_MACHINES.md` + `BUSINESS_RULES_PHASE1.md` §15 |

**Verdict:** Infrastructure hardening for Phase 2.1 is **complete**. Phase 3 may start for AI workflow and profile versioning **subject to** implementing transition services and Apply in later tasks; run DB-backed hardening tests in an environment with `DATABASE_URL` before production deploy.

---

## گزارش اجباری پایان فاز (`text.txt` §521–532)

| Item | Content |
|------|---------|
| **فایل‌های بررسی‌شده** | `entity-profile.service.js`, `entity-profile.validation.js`, `prisma/schema.prisma`, migration Phase 2, `database_constraints.sql`, `docs/BUSINESS_RULES_PHASE1.md`, `text.txt` |
| **فایل‌های ایجادشده** | `docs/ENTITY_PROFILE_STATE_MACHINES.md`, `docs/PHASE_2.1_CHANGE_REPORT.md`, `tests/entity-profile.hardening.test.js` |
| **فایل‌های تغییرکرده** | Service/validation entity-profile, `database_constraints.sql`, `schema.prisma` (comment), `tests/entity-profile.validation.test.js` |
| **مدل‌های تغییرکرده** | هیچ (فقط کامنت Prisma روی `EntityProfileSection`) |
| **Migrationهای ایجادشده** | هیچ |
| **Constraintهای اضافه/تغییر** | ایندکس‌های هم‌راستا در `database_constraints.sql` (§4 بالا) |
| **API جدید/تغییر** | هیچ |
| **تست‌ها** | `node --test tests/entity-profile*.js` → 11 pass, 2 skip (no DB); full suite 103 pass / 1 fail (person-job-profile, خارج از scope) |
| **ریسک‌های باقی‌مانده** | Apply/state transitions؛ تست DB یکپارچه بدون `DATABASE_URL`؛ رگرسیون person-job-profile |
| **تصمیم‌های فاز بعد** | Phase 3 goal definitions؛ Apply تراکنشی؛ بستن Open Issues 15.x برای مجوز |

---

## File touch list

- `src/modules/entity-profile/entity-profile.service.js`
- `src/modules/entity-profile/entity-profile.validation.js`
- `database_constraints.sql`
- `prisma/schema.prisma` (comment only)
- `docs/ENTITY_PROFILE_STATE_MACHINES.md` (new)
- `docs/PHASE_2.1_CHANGE_REPORT.md` (this file)
- `tests/entity-profile.hardening.test.js` (new)
- `tests/entity-profile.validation.test.js`