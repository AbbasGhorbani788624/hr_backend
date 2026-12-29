# Audit: Self-Assessment → AI Analysis (pre/post payload v2)

## 1. مسیر فعلی (قبل از تغییر payload مدل)

| مرحله | محل |
|--------|-----|
| ساخت اسکیما | `buildGoalAlignedSelfAssessmentSchema` در `evaluation-self-assessment-goal-form.service.js` |
| ذخیره snapshot | `evaluation_form_snapshots` (`kind: SELF_ASSESSMENT`, `form_source: GOAL_DERIVED`) در `createSelfAssessmentDraft` |
| پاسخ کاربر | `evaluation_self_assessments.responses`؛ پس از submit: `submitted_responses_snapshot` |
| اعتبارسنجی | `validateSelfAssessmentResponses` → `evaluation-form-snapshot-response.validation.js` |
| زمان‌بندی تحلیل | `scheduleSelfAssessmentAnalysis` در `evaluation-self-assessment.service.js` (`setImmediate` → `runSelfAssessmentAnalysis`) |
| ساخت snapshot AI run | `acquireAnalysisExecutionSlot` در `evaluation-self-assessment-analysis.service.js` |
| ارسال به Provider | `generateDomainStructuredOutput` با `kind: SELF_ASSESSMENT_ANALYSIS` |

## 2. وابستگی‌ها به ساختار قبلی payload مدل

- **خروجی تحلیل** (`analysisJsonSchema`): وابسته به ورودی نیست — `summary`, `strengths`, `growthAreas`, `goalAlignmentNotes`.
- **UI / چت**: از `analysisOutput` می‌خواند، نه از `inputSnapshot`.
- **`evaluation_ai_runs.input_snapshot`**: فقط audit داخلی؛ API عمومی consumer نشده در تست‌ها.
- **سنتز ارزیابی نهایی** (`buildEvaluationAnalysisInputSnapshot`): مسیر جدا؛ تغییر نکرده.
- **تولید فرم خودارزیابی با AI** (`evaluation-self-assessment-ai.service.js`): kind دیگر؛ تغییر نکرده.

## 3. پس از تغییر

- **به مدل**: `buildSelfAssessmentAnalysisUserPayload` → `sections` + `supplementaryNote`.
- **در DB روی AiRun**: `inputSnapshot.audit` (اسکیمای کامل قبلی) + `inputSnapshot.analysisUserPayload` (کپی ارسالی).
- **Prompt version**: `evaluation-self-assessment-analysis-v2`.

## 4. ارزیابی‌های دیگر

Mapperهای مشابه (بدون تغییر در این task):

- `buildEvaluationAnalysisInputSnapshot` — TOP_DOWN synthesis
- `evaluation-final-form-ai.service.js` — تولید فرم نهایی
- `evaluation-goal-suggestion-context.service.js` — پیشنهاد هدف

توابع قابل استفاده مجدد برای آینده: `buildRatingScaleOptionsFromQuestion`, `buildRatingScaleSelectionFromQuestion`.