# Competency Resolution Architecture

## Flow

```mermaid
flowchart TD
  A[Owner descriptors COMPANY..EMPLOYEE] --> B[Load direct ACTIVE junction lines]
  C[ACTIVE propagations for company] --> D[Match primary position]
  D --> E[Load department lines by sourceProfileId]
  B --> F[Contributions array]
  E --> F
  F --> G[mergeCompetencyContributions MAX_LEVEL]
  G --> H[Profile resolution / effective API]
```

## Modules

| Module | Role |
|--------|------|
| `competency-effective-resolution.service.js` | Contributions + propagation match |
| `competency-merge.js` | Deterministic dedup + provenance |
| `department-competency-propagation.service.js` | CRUD / preview / cancel |
| `department-tree.js` | Subtree department IDs |
| `profile-resolution.shared.js` | Shared owner descriptors |

## Permissions

| Code | Use |
|------|-----|
| `competency.propagation.read` | List / preview / positions index |
| `competency.propagation.write` | Create / patch / cancel |
| `competency.effective.read` | Effective competency endpoints |

`COMPANY_ADMIN` receives all three via migration seed (assignable to custom roles).

## Local setup

```bash
npx prisma migrate deploy
node seed.js   # refreshes COMPANY_ADMIN permission links for new codes
node --test tests/competency-merge.test.js tests/competency-inheritance.test.js
node --test tests/*.test.js test/*.test.js
```

Migration: `20261204120000_pd_inh_competency_propagation`.