# گزارش ممیزی نهایی Seed دمو — HR

تاریخ: ۱۴۰۴/۰۹/۱۰ (محیط توسعه محلی)  
شرکت دمو: `ae4aeff1-e87d-42be-ad67-bcdbff5ba527` (`DEMO_SEED_V1`)  
ابزارهای اجرا: `seed/audit/data-integrity.mjs`، `seed/audit/idempotency.mjs`، `seed/audit/api-audit.mjs`

---

## ۱. صحت داده (Database)

| بررسی | نتیجه | جزئیات |
|--------|--------|--------|
| FK / tenant شرکت | **PASS** | همه کارمندان `companyId` یکسان؛ شایستگی‌های پروفایل با `competencyId` سطح هماهنگ |
| PERSON/JOB/POSITION sections | **PASS** | قوانین subject و null بودن assignmentId رعایت شده |
| JobCompetency / PositionCompetency | **PASS** | `requiredLevelId` متعلق به همان `competencyId` |
| CompanyCompetency | **PASS** | ۲ رکورد برای comm + nodejs (بدون API جدا) |
| وضعیت انتساب‌ها | **PASS** | ACTIVE / ENDED / SUSPENDED / آینده (`2027-06-01`)؛ ENDED دارای `endDate` |
| تکراری انتساب | **PASS** (پس از اصلاح) | ۶ انتساب فعال غیرحذف‌شده؛ dedupe در seed |

**شمارنده‌های نهایی:** 3 کارمند، 2 شغل، 2 پست، 3 job assignment، 6 position assignment، 24 profile section، 10 عملکرد، 11 شایستگی پروفایل.

---

## ۲. Idempotency (`npm run seed:demo` × ۳)

| معیار | نتیجه |
|--------|--------|
| UUIDهای `assignmentSeedKeys` ثابت | **PASS** |
| تعداد رکوردها ثابت | **PASS** |
| بدون duplicate جدید | **PASS** |

اسکریپت: `node seed/audit/idempotency.mjs`

### باگ قطعی اصلاح‌شده

پس از تست API `correct` روی انتساب PROJECT، seed قبلی انتساب دوم می‌ساخت (`positionAssignments: 7`).  
**اصلاح** در `seed/steps/profiles.js`: جستجوی سناریو با `assignmentType + startDate`، بازگردانی soft-delete، dedupe orphan، و **عدم بازگردانی انتساب `CANCELLED` به `ACTIVE`** (پس از `POST .../cancel`، seed دمو دیگر فیلدهای لغو را پاک نمی‌کند). سناریوی `admin-future-cancel` در صورت نیاز انتساب آیندهٔ جدید می‌سازد و ناسازگاری قدیمی seed+audit را یک‌بار ترمیم می‌کند.

---

## ۳. امنیت و دسترسی (HTTP)

| سناریو | نتیجه |
|--------|--------|
| `demo.sara` → `GET .../employees` | **PASS** — 403 |
| `demo.admin` → `GET .../employees` شرکت دیگر (UUID جعلی) | **PASS** — 403 |
| حذف انتساب primary سارا با سابقه عملیاتی | **PASS** — 409 |
| حذف انتساب ENDED با سابقه (`sara-transfer-ended-hr`) | **PASS** — 409 |

---

## ۴. فرانت‌اند

| حساب | نتیجه |
|------|--------|
| demo.admin / demo.sara / demo.ali | **NOT TESTED** — تلاش خودکار مرورگر به‌دلیل قطع session ابزار؛ صفحه `/login` در `localhost:5173` در دسترس بود. تست دستی توصیه می‌شود. |

---

## ۵. جدول Endpointها (`app.js`)

**PASS** = درخواست واقعی موفق (یا خطای مورد انتظار ۴۰۹/۴۰۳) در این ممیزی.  
**NOT TESTED** = عمداً اجرا نشده (مثلاً POST تخریبی یا سوپرادمین).

### سلامت

| Endpoint | داده | کاربر | درخواست | ساختار | دسترسی | **وضعیت** |
|----------|------|--------|---------|--------|--------|-----------|
| `GET /health` | — | — | 200 | `{status:"ok"}` | — | **PASS** |

### Auth — `/api/auth`

| Endpoint | داده | کاربر | درخواست | ساختار | دسترسی | **وضعیت** |
|----------|------|--------|---------|--------|--------|-----------|
| `POST /login` | ۳ حساب دمو | — | 200 | `data.user` | — | **PASS** |
| `GET /me` | roles | admin/sara/ali | 200 | `data.user.username` | — | **PASS** |
| `POST /refresh` | cookie | admin | 200 | — | — | **PASS** |
| `POST /logout` | cookie | ali | 200 | — | — | **PASS** |
| `PATCH /me/username` | — | — | — | — | — | **NOT TESTED** |
| `POST /me/password` | — | — | — | — | — | **NOT TESTED** |

### Admin — `/api/admin/companies`

| Endpoint | **وضعیت** | یادداشت |
|----------|-----------|---------|
| `POST /` | **NOT TESTED** | خارج از seed دمو؛ نیاز superadmin |

### Company profile — `/api/company`

| Endpoint | **وضعیت** | یادداشت |
|----------|-----------|---------|
| `GET /profile` | **PASS** | demo.admin |
| `PATCH /profile` | **NOT TESTED** | mutate عمداً اجرا نشد |

### Employees — `/api/companies/:companyId/employees`

| Endpoint | **وضعیت** | یادداشت |
|----------|-----------|---------|
| `GET /` | **PASS** | ≥۳ کارمند؛ `data` + `pagination` |
| `POST /` | **NOT TESTED** | |
| `PATCH /:id/username` | **NOT TESTED** | |
| `PATCH /:id/password` | **NOT TESTED** | |

### Competency categories — `/api/company/competency-categories`

| Endpoint | **وضعیت** |
|----------|-----------|
| `GET /` | **PASS** |
| `POST /` | **NOT TESTED** |
| `PATCH /:id` | **NOT TESTED** |
| `DELETE /:id` | **NOT TESTED** |

### Competencies — `/api/companies/:companyId/competencies`

| Endpoint | **وضعیت** |
|----------|-----------|
| `GET /` | **PASS** |
| `POST /` | **NOT TESTED** |
| `PATCH /:id` | **NOT TESTED** |
| `DELETE /:id` | **NOT TESTED** |

### Competency levels — `/api/company/competencies/:id/levels`

| Endpoint | **وضعیت** |
|----------|-----------|
| `GET /` | **PASS** |
| `POST /` | **NOT TESTED** |
| `PATCH /:levelId` | **NOT TESTED** |
| `DELETE /:levelId` | **NOT TESTED** |

### Jobs — `/api/company/jobs`

| Endpoint | **وضعیت** |
|----------|-----------|
| `GET /` | **PASS** |
| `GET /:jobId/competencies` | **PASS** |
| `POST /` | **NOT TESTED** |
| `PATCH /:id` | **NOT TESTED** |
| `DELETE /:id` | **NOT TESTED** |
| `PUT /:jobId/competencies` | **NOT TESTED** |

### Positions — `/api/company/positions`

| Endpoint | **وضعیت** |
|----------|-----------|
| `GET /` | **PASS** |
| `GET /:id/competencies` | **PASS** |
| `POST /` | **NOT TESTED** |
| `PATCH /:id` | **NOT TESTED** |
| `DELETE /:id` | **NOT TESTED** |
| `PUT /:id/competencies` | **NOT TESTED** |

### Position assignments (admin) — `/api/company/position-assignments`

| Endpoint | **وضعیت** | یادداشت |
|----------|-----------|---------|
| `POST /:id/correct` | **PASS** | ali-suspended → POS-HR-01؛ سپس `seed:demo` بازگردانی |
| `POST /:id/cancel` | **PASS** | admin-future؛ سپس seed بازگردانی |
| `DELETE /:id` (مجاز) | **PASS** | admin-deletable بدون سوابق؛ soft-delete |
| `DELETE /:id` (مسدود) | **PASS** | primary + ended با سوابق → 409 |

### Person profile — `/api/me/profile/person`

| Endpoint | admin | sara | ali | **وضعیت کلی** |
|----------|-------|------|-----|----------------|
| `GET /basic` | **PASS** | **PASS** | **PASS** | **PASS** |
| `PATCH /basic` | — | — | — | **NOT TESTED** |
| `GET /performance` | **PASS** | **PASS** | **PASS** | **PASS** |
| `PATCH /performance` | — | — | — | **NOT TESTED** |
| `GET /competencies` | **PASS** | **PASS** (+ catalog) | **PASS** | **PASS** |
| `PATCH /competencies` | — | — | — | **NOT TESTED** |
| `GET /jobs` | **PASS** (0) | **PASS** (2) | **PASS** (1) | **PASS** |
| `POST /jobs` | — | — | — | **NOT TESTED** |
| `PATCH /jobs/:id` | — | — | — | **NOT TESTED** |
| `PATCH /jobs/:id/profile` | — | — | — | **NOT TESTED** |
| `GET /positions` | **PASS** (2) | **PASS** (2) | **PASS** (2) | **PASS** |
| `POST /positions` | — | — | — | **NOT TESTED** |
| `PATCH /positions/:id` | — | — | — | **NOT TESTED** |
| `PATCH /positions/:id/profile` | — | — | — | **NOT TESTED** |

---

## ۶. جمع‌بندی

| وضعیت | تعداد تقریبی |
|--------|----------------|
| **PASS** | ۳۳ endpoint/سناریو با درخواست HTTP واقعی |
| **NOT TESTED** | ۲۴ endpoint عمداً mutate/سوپرادمین/فرانت |
| **FAIL** | ۰ (پس از اصلاح idempotency و assert لیست کارمندان) |

### تفاوت «وجود داده» و «PASS»

همه endpointهای GET فهرست‌شده علاوه بر وجود رکورد در DB، با **login + cookie** و پاسخ `success: true` تأیید شدند.  
Endpointهای PATCH/POST/DELETE (به‌جز عملیات ادمین انتساب) فقط از نظر **وجود پیش‌نیاز** در دیتابیس پوشش دارند و در این ممیزی **NOT TESTED** ثبت شدند.

### تکرار ممیزی

```bash
cd backend
node seed/audit/data-integrity.mjs
node seed/audit/idempotency.mjs
curl.exe -s http://127.0.0.1:4000/health   # باید backend روشن باشد
node seed/audit/api-audit.mjs                # شامل عملیات‌های ادمین؛ بعد از آن: npm run seed:demo
```

---

## ۷. تغییرات کد در این ممیزی

فقط `seed/steps/profiles.js` (رفع duplicate/cancel/soft-delete پس از تست API).  
اسکریپت‌های کمکی در `seed/audit/` (گزارش‌گیری؛ جزو seed اصلی نیستند).