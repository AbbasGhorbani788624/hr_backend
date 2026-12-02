# گزارش تغییر منطق شغل (EmployeeJobAssignment)

## ۱. فایل‌های Backend تغییرکرده

- `src/modules/person-profile/person-job-profile.service.js`
- `src/modules/person-profile/person-job-profile.controller.js`
- `src/modules/person-profile/person-job-profile.routes.js`
- `tests/person-job-profile-change.test.js` (جدید)

## ۲. فایل‌های Frontend تغییرکرده

- `src/components/profile/JobAssignmentForm.tsx`
- `src/components/profile/JobChangeForm.tsx` (جدید)
- `src/components/profile/JobProfileSection.tsx`
- `src/components/profile/jobProfileSchema.ts`

## ۳. API جدید

**`POST /api/me/profile/person/jobs/:assignmentId/change`**

احراز هویت: کاربر لاگین‌شده؛ فقط سابقهٔ خودش.

### بدنه

```json
{
  "newJobId": "uuid",
  "effectiveDate": "YYYY-MM-DD",
  "isPrimary": false,
  "proficiencyLevel": "INTERMEDIATE",
  "description": "اختیاری"
}
```

الزامی: `newJobId`, `effectiveDate`

### پاسخ موفق (۲۰۰)

```json
{
  "success": true,
  "message": "تغییر شغل با موفقیت ثبت شد",
  "data": {
    "previousAssignment": { "...": "سابقه INACTIVE شده" },
    "assignment": { "...": "سابقه ACTIVE جدید" }
  }
}
```

## ۴. قوانین اعتبارسنجی جدید

| کد | وضعیت | شرایط |
|----|--------|--------|
| `JOB_ASSIGNMENT_JOB_CHANGE_NOT_ALLOWED` | 409 | `PATCH` با `jobId` متفاوت |
| `JOB_ASSIGNMENT_NOT_ACTIVE_FOR_CHANGE` | 409 | تغییر روی سابقه غیرفعال |
| `JOB_CHANGE_SAME_JOB` | 409 | مقصد = شغل فعلی |
| `INVALID_JOB_CHANGE_EFFECTIVE_DATE` | 400 | `effectiveDate` ≤ تاریخ شروع سابقه |
| `INVALID_JOB_CHANGE_DATE_RANGE` | 400 | بازه خاتمه نامعتبر |
| `INVALID_JOB` | 400 | شغل مقصد غیرفعال یا نامعتبر |
| `JOB_ASSIGNMENT_NOT_FOUND` | 404 | سابقه یافت نشد / مالکیت |

قرارداد تاریخ: **پایان سابقه قبلی = روز قبل از `effectiveDate`** (بازه‌های مجاور طبق `BACKEND_INTEGRITY_REQUIREMENTS.md`).

## ۵. Migration

**نیاز نیست** — ساختار `EmployeeJobAssignment` و `ProfileSection` تغییر نکرد.

## ۶. تست‌ها

از پوشه `backend`:

```bash
node --test tests/person-job-profile-change.test.js tests/person-job-profile.test.js
```

پوشش: `resolveJobChangeEndDate`, مسدودسازی PATCH، تغییر موفق با حفظ عملکرد قبلی، رد INACTIVE، اعتبارسنجی مسیر.

## ۷. محدودیت‌های باقی‌مانده

- تست‌های ۸–۱۵ با پایگاه داده واقعی (overlap GiST، rollback Prisma) در فایل mock پوشش داده نشده؛ در محیط integration باید تکمیل شوند.
- تاریخ آینده برای شروع سابقه جدید مجاز است (مثل ثبت عادی).
- عملیات فقط self-service است؛ ادمین HR جداگانه ندارد.

## ۸. نمونه Postman

```http
POST http://localhost:4000/api/me/profile/person/jobs/{{assignmentId}}/change
Cookie: token=...
Content-Type: application/json

{
  "newJobId": "{{targetJobId}}",
  "effectiveDate": "2026-03-01",
  "isPrimary": true,
  "proficiencyLevel": "ADVANCED",
  "description": "انتقال به شغل جدید"
}
```

## ۹. قبل / بعد (نمونه)

**قبل:** یک ردیف `ACTIVE`, `jobId=A`, `startDate=2025-01-01`, `endDate=null`, عملکرد روی `assignmentId=old`

**بعد:**  
- ردیف `old`: `INACTIVE`, `endDate=2025-02-28`, همان `jobId=A`, عملکرد دست‌نخورده  
- ردیف `new`: `ACTIVE`, `jobId=B`, `startDate=2026-03-01`, `profileSections` خالی تا کاربر پر کند