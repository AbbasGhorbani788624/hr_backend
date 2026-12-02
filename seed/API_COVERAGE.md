# گزارش پوشش Seed دمو (V2)

پیش‌نیاز:

1. `node seed.js` — نقش‌های سیستمی + سوپرادمین (env)
2. `npm run seed:demo` — شرکت نمونه آویژه

رمز حساب‌های دمو: `Demo@1404`

## کلیدهای انتساب نمونه (`assignmentSeedKeys`)

| seedKey | سناریو | تست API |
|---------|--------|---------|
| `sara-primary-job` / `sara-primary-position` | انتساب اصلی فعال | پروفایل شخص، PATCH job/position |
| `sara-onboarding-hr-job` | شغل INACTIVE با پروفایل JOB | تاریخچه شغل، GET jobs |
| `sara-transfer-ended-hr` | پست ENDED + سوابق عملیاتی | ENDED immutability، حذف مسدود |
| `ali-primary-*` | انتساب HR فعال با پروفایل پر | حذف مسدود روی primary |
| `ali-suspended-project-dev` | پست PROJECT SUSPENDED بدون پروفایل | اصلاح پست (correct) |
| `admin-future-cancel` | انتساب آینده بدون سوابق | `POST .../cancel` |
| `admin-deletable-empty` | پست ENDED بدون سوابق | `DELETE .../:id` |
| `admin` (پروفایل PERSON) | مدیر بدون انتساب اصلی | basic / performance / competencies |

`CompanyCompetency`: API جدا ندارد؛ فقط در `GET /api/me/profile/person/competencies` برای expectedLevel استفاده می‌شود — در seed پر شده است.

---

## Legend

- **COMPLETE** — سناریوهای اصلی کسب‌وکار با داده قابل تست
- **PARTIAL** — قابل تست با داده حداقلی یا بدون state اختصاصی DB
- **NOT COVERED** — عمداً خارج از seed دمو

---

### `GET /health`

| وضعیت | **NOT COVERED** |
| سناریو | بدون DB |

---

### `/api/auth`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `POST /login` | **COMPLETE** | demo.admin، demo.sara، demo.ali؛ سوپرادمین از seed.js |
| `GET /me` | **COMPLETE** | نقش COMPANY_ADMIN / EMPLOYEE، companyId |
| `POST /refresh` | **PARTIAL** | فقط با کوکی/JWT پس از login |
| `POST /logout` | **PARTIAL** | همان |
| `PATCH /me/username` | **PARTIAL** | هر حساب دمو؛ بدون داده از پیش |
| `POST /me/password` | **PARTIAL** | همان |

---

### `/api/admin/companies`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `POST /` | **NOT COVERED** | شرکت دمو مستقیم در DB (مکمل seed.js) |

---

### `/api/company`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /profile` | **COMPLETE** | ماموریت، چشم‌انداز، KPI شرکت آویژه |
| `PATCH /profile` | **COMPLETE** | به‌روزرسانی فیلدهای استراتژی |

---

### `/api/companies/:companyId/employees`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /` | **COMPLETE** | ۳ کارمند + جستجو/صفحه‌بندی |
| `POST /` | **COMPLETE** | شرکت و ادمین موجود برای ایجاد نفر جدید |
| `PATCH /:employeeId/username` | **COMPLETE** | EMP-1001، EMP-1002، EMP-ADMIN |
| `PATCH /:employeeId/password` | **COMPLETE** | همان |

---

### `/api/company/competency-categories`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /` | **COMPLETE** | ۲ دسته |
| `POST /` | **COMPLETE** | کاتالوگ پایه موجود |
| `PATCH /:id` | **COMPLETE** | |
| `DELETE /:id` | **PARTIAL** | حذف دسته بدون وابستگی سنگین؛ دسته‌های seed به شایستگی وصل‌اند |

---

### `/api/companies/:companyId/competencies`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /` | **COMPLETE** | CMP-COMM-01، CMP-NODE-01 |
| `POST /` | **COMPLETE** | |
| `PATCH /:id` | **COMPLETE** | |
| `DELETE /:id` | **PARTIAL** | وابسته به Job/Position competency |

---

### `/api/company/competencies/:id/levels`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /` | **COMPLETE** | ۳ سطح هر شایستگی |
| `POST /` | **COMPLETE** | |
| `PATCH /:levelId` | **COMPLETE** | |
| `DELETE /:levelId` | **PARTIAL** | سطوح در JobCompetency استفاده شده |

---

### `/api/company/jobs`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /` | **COMPLETE** | JOB-HR-01، JOB-DEV-01 |
| `POST /` | **COMPLETE** | |
| `PATCH /:id` | **COMPLETE** | |
| `DELETE /:id` | **PARTIAL** | مشاغل دارای انتساب |
| `GET /:jobId/competencies` | **COMPLETE** | الزامات شایستگی |
| `PUT /:jobId/competencies` | **COMPLETE** | |

---

### `/api/company/positions`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /` | **COMPLETE** | POS-HR-01، POS-DEV-01 |
| `POST /` | **COMPLETE** | دپارتمان‌های seed |
| `PATCH /:id` | **COMPLETE** | |
| `DELETE /:id` | **PARTIAL** | پست‌های دارای انتساب |
| `GET /:id/competencies` | **COMPLETE** | |
| `PUT /:id/competencies` | **COMPLETE** | |

---

### `/api/company/position-assignments` (ادمین)

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `POST /:id/correct` | **COMPLETE** | انتساب `ali-suspended-project-dev` (بدون سوابق عملیاتی) |
| `POST /:id/cancel` | **COMPLETE** | انتساب `admin-future-cancel` (start آینده) |
| `DELETE /:id` | **COMPLETE** | مجاز: `admin-deletable-empty`؛ مسدود: primary سارا/علی یا `sara-transfer-ended-hr` با سوابق |

---

### `/api/me/profile/person/basic`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /basic` | **COMPLETE** | سه کاربر با نام، کدملی، تلفن |
| `PATCH /basic` | **COMPLETE** | |

---

### `/api/me/profile/person/performance`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /performance` | **COMPLETE** | اهداف و توضیح بخش برای admin/sara/ali |
| `PATCH /performance` | **COMPLETE** | |

---

### `/api/me/profile/person/competencies`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /competencies` | **COMPLETE** | تحصیل/تجربه/آموزش + expected از CompanyCompetency + self |
| `PATCH /competencies` | **COMPLETE** | |

---

### `/api/me/profile/person/jobs`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /jobs` | **COMPLETE** | فعال + تاریخچه INACTIVE سارا |
| `POST /jobs` | **COMPLETE** | کاتالوگ شغل موجود |
| `PATCH /jobs/:assignmentId` | **COMPLETE** | ویرایش بدون تغییر `jobId` (تغییر شغل ممنوع) |
| `POST /jobs/:assignmentId/change` | **COMPLETE** | خاتمه ACTIVE + سابقه جدید |
| `PATCH /jobs/:assignmentId/profile` | **COMPLETE** | سوابق عملکرد و شایستگی JOB (primary + onboarding) |

---

### `/api/me/profile/person/positions`

| Endpoint | وضعیت | سناریوهای قابل تست |
|----------|--------|---------------------|
| `GET /positions` | **COMPLETE** | ACTIVE، ENDED، SUSPENDED، آینده |
| `POST /positions` | **COMPLETE** | ظرفیت پست |
| `PATCH /positions/:assignmentId` | **COMPLETE** | ACTIVE/SUSPENDED/ENDED خودخدمات |
| `PATCH /positions/:assignmentId/profile` | **COMPLETE** | سوابق POSITION روی primary و ended transfer |

---

## جمع‌بندی

| وضعیت | تعداد تقریبی endpoint |
|--------|----------------------|
| COMPLETE | ۴۲ |
| PARTIAL | ۹ |
| NOT COVERED | ۲ (`POST admin/companies`, `GET health`) |

به‌جز seed.js (نقش‌ها + سوپرادمین) و endpoints بدون نیاز داده DB، **همه APIهای ثبت‌شده در `app.js` حداقل PARTIAL و عمدتاً COMPLETE** هستند.

## اجرا و idempotency

```bash
cd backend
node seed.js
npm run seed:demo
npm run seed:demo   # اجرای مجدد — به‌روزرسانی، بدون duplicate شرکت
```

شرکت با مارکر `DEMO_SEED_V1` در `description` شناسایی می‌شود.