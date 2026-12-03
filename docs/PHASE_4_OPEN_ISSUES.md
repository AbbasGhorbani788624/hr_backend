# Phase 4 — Open issues (pre-implementation)

| ID | Topic | Blocker for DDL? |
|----|--------|----------------|
| **P4-D1** | Partial unique predicate: junction `status = ACTIVE` vs profile `ACTIVE` + line “approved” (`text.txt` §280 uses both ACTIVE and APPROVED) | **Yes** — index definition |
| **P4-D2** | `replaceJobCompetencies` / `replacePositionCompetencies`: delegate to draft profile vs hard deprecate | **Yes** — behavior + tests |
| **P4-D3** | Legacy row backfill: synthetic `EntityProfile` v1 vs nullable `profileId` | **Yes** — migration SQL |
| **15.4** | Junction unique vs versioning (BUSINESS_RULES) | **Yes** — same as P4-D1/D3 |
| **15.5** | AI input snapshots vs resolve ancestry | No — Phase 6 resolve |
| **SM-ES-1** | Section ARCHIVED enum | No — design only |
| **P4-D4** | HTTP surface for `EntityProfile` list/create (Phase 2 gap) | No for schema; **Yes** for E2E APIs |
| **P4-D5** | Company/Department/Person competency write APIs (no replace today) | No — Phase 4 can be schema+Apply for Job/Position first |