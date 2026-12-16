# Evaluation 360 — HTTP API (backend)

پیشوند tenant: `/api/companies/:companyId`  
پیشوند خارجی (بدون JWT): `/api/evaluation/external`  
احراز هویت tenant: `Authorization: Bearer <accessToken>`

## Cron / زمان‌بندی (فقط مدیر شرکت — COMPANY_ADMIN)

| Method | Path | Body |
|--------|------|------|
| POST | `/evaluation/process-phase-schedule` | `{ "asOf"?: ISO }` — **توصیه cron** |
| POST | `/evaluation/process-initial-phase-expirations` | `{ "asOf"?: ISO }` |
| POST | `/evaluation/process-during-phase-expirations` | `{ "asOf"?: ISO }` |
| POST | `/evaluation/process-final-phase-expirations` | `{ "asOf"?: ISO }` |

## کارتابل مشارکت (کارمند)

| Method | Path |
|--------|------|
| GET | `/evaluation/participation-assignments` |

## دوره و تخصیص

| Method | Path |
|--------|------|
| GET | `/evaluation/health` |
| POST/GET/PATCH | `/evaluation-cycles`, `/evaluation-cycles/:cycleId` |
| GET | `/evaluation-cycles/:cycleId/activation-readiness` |
| POST | `/evaluation-cycles/:cycleId/activate` |
| POST | `/evaluation-cycles/:cycleId/participants/preview` (read-only proposals) |
| POST | `/evaluation-cycles/:cycleId/participants` (explicit reviewed pairs) |
| GET/PATCH/DELETE | `/evaluation-assignments/:assignmentId` (DELETE only in DRAFT) |

## قالب فرم (ادمین)

| Method | Path |
|--------|------|
| GET/POST | `/evaluation-form-templates` |
| GET/PATCH | `/evaluation-form-templates/:templateId` |
| PUT | `/evaluation-form-templates/:templateId/questions` |
| POST | `/evaluation-form-templates/:templateId/publish` |

## INITIAL — اهداف و خودارزیابی

| Method | Path |
|--------|------|
| GET | `/evaluation-assignments/:assignmentId/goals` |
| POST | `/evaluation-assignments/:assignmentId/goals/suggest-ai` |
| PUT | `/evaluation-assignments/:assignmentId/goals` |
| POST | `.../goals/submit-for-agreement`, `.../goals/approve` |
| GET/POST | `.../self-assessment`, `.../self-assessment/generate` |
| PATCH/POST | `.../self-assessment/responses`, `.../self-assessment/submit` |

## DURING — تعامل و شواهد

| Method | Path |
|--------|------|
| GET/POST | `/evaluation-assignments/:assignmentId/interactions` |
| GET/POST | `/evaluation-assignments/:assignmentId/evidence` |
| PATCH | `/evaluation-assignments/:assignmentId/evidence/:evidenceId` |

## FINAL — فرم نهایی

| Method | Path |
|--------|------|
| GET/POST | `.../final-form`, `.../final-form/generate` (TOP_DOWN) |
| POST | `.../final-form/bootstrap` |
| PATCH/POST | `.../final-form/responses`, `.../final-form/submit` |

## ارزیاب خارجی

| Method | Path |
|--------|------|
| POST | `.../external-access`, `.../external-access/revoke` |

خارجی (هدر `Authorization: Bearer <token>`):

| Method | Path |
|--------|------|
| GET/PATCH/POST | `/assignments/:assignmentId/final-form`, `.../responses`, `.../submit` |

## تحلیل و نتیجه (فاز ۸)

| Method | Path |
|--------|------|
| POST | `.../analysis/run` `{ "forceRetry"?: boolean }` |
| GET | `.../analysis` |
| GET | `.../result` |
| POST | `.../result/publish` |

## کدهای خطای رایج

| Code | معنی |
|------|------|
| `ASSIGNMENT_NOT_IN_INITIAL` / `DURING` / `FINAL` | فاز جاری |
| `FORBIDDEN` / `EVALUATEE_REQUIRED` | نقش |
| `EXTERNAL_SUBMITTER_REQUIRED` | فقط لینک خارجی |
| `FINAL_FORM_SUBMITTED` | قفل پس از ارسال |
| `EVALUATION_RESULT_NOT_PUBLISHED` | نتیجه برای evaluatee |

لیست audit actions: `src/modules/evaluations/evaluation-audit.catalog.js`