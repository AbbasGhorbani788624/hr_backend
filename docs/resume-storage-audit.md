# Audit: ذخیره‌سازی فایل رزومه کارکنان (Phase 1)

**تاریخ بررسی:** ۱۴۰۴/۱۰/۰۸ (۲۰۲۶-۱۲-۲۹)  
**محدوده:** فقط خواندن کد و وضعیت `uploads` — بدون تغییر منطق اجرایی

---

## ۱. خلاصه وضعیت فعلی

| موضوع | وضعیت فعلی |
|--------|------------|
| محل فیزیکی رزومه | `uploads/users/{userId}/resume/{uuid}.{ext}` |
| مرجع منطقی در DB | `persons.resume_file_key` (مسیر نسبی زیر `uploads/`) |
| سرویس ذخیره | `savePersonResumeFile` در `backend/src/utils/storage.js` |
| دانلود | URL عمومی استاتیک `/uploads/{key}` — **بدون** endpoint اختصاصی با RBAC |
| ارتباط با شرکت | در مسیر فایل **لحاظ نمی‌شود**؛ فقط `userId` حساب متصل به `Person` |
| مدل `files` | برای رزومه استفاده **نمی‌شود** (جدول جدا برای شواهد/پیوست‌های دیگر) |
| فیلد قدیمی `persons.resume` | متن آزاد؛ هنگام آپلود فایل `null` می‌شود، مسیر آپلود متکی بر آن نیست |

ساختار هدف (شرکت → `resumes` → پوشه کارمند → `resume.{ext}`) **هنوز پیاده‌سازی نشده** است.

---

## ۲. ساختار فعلی پوشه `uploads`

**ریشه:** `path.join(process.cwd(), "uploads")` — با اجرای `server.js` از پوشه `backend`، مسیر عملی `backend/uploads/` است.

### ۲.۱. انواع مسیر در `storage.js`

| نوع | الگوی مسیر |
|-----|------------|
| آواتار | `users/{userId}/avatar/{uuid}{ext}` |
| رسانه خصوصی کاربر | `users/{userId}/media/{uuid}{ext}` |
| listing (legacy) | `listings/{listingId}/images|videos/...` |
| **رزومه** | `users/{userId}/resume/{uuid}{ext}` |

### ۲.۲. موجودی فایل (محیط توسعه محلی)

```
backend/uploads/
└── users/
    └── 94337fba-d6bb-4ac7-91a7-7fc8a047599a/
        └── resume/
            └── 11b0657f-48de-476c-9ec9-aa91e4359bde.docx  (~۲۹ KB)
```

- پرس‌وجوی Prisma روی DB متصل به `.env` فعلی: **هیچ** ردیفی با `resume_file_key` یا `resume` پر نشده.
- کاربر با همان UUID در جدول `users` **وجود ندارد** → فایل احتمالاً باقی‌مانده محیط/دیتابیس دیگر (**orphan**) است.

---

## ۳. APIها و سرویس‌ها

### ۳.۱. نقشه endpointها

| عملیات | Method | مسیر API | کنترلر / سرویس |
|--------|--------|----------|----------------|
| آپلود (خودخدمت) | `POST` | `/api/me/profile/person/resume` | `person-basic.controller` → `uploadPersonResume` |
| حذف (خودخدمت) | `DELETE` | `/api/me/profile/person/resume` | `removePersonResume` |
| دریافت متادیتا (خودخدمت) | `GET` | `/api/me/profile/person/basic` | `resumeFile` در پاسخ `getPersonBasicProfile` |
| آپلود (ادمین شرکت) | `POST` | `/api/companies/:companyId/employees/:employeeId/person-collections/resume` | `employee-person-collections` → همان `uploadPersonResume` |
| حذف (ادمین) | `DELETE` | همان با `DELETE` | `removePersonResume` |
| دریافت متادیتا (ادمین) | `GET` | `.../person-collections` | فیلد `resumeFile: { url, key }` |
| **دانلود اختصاصی** | — | **وجود ندارد** | فرانت لینک مستقیم به `/uploads/...` می‌سازد |

ثبت routeها: `backend/src/app.js` (prefixهای `/api/me/profile/person` و `/api/companies/:companyId`).

### ۳.۲. جریان آپلود (`uploadPersonResume`)

فایل: `backend/src/modules/person-profile/person-basic.service.js`

1. اعتبار وجود فایل multipart
2. `savePersonResumeFile(file, { userId })` — مسیر فقط از **`userId` ورودی** (برای ادمین: `userId` **کارمند هدف**، نه آپلودکننده)
3. `getAuthenticatedEmployee` — کاربر باید به یک `Employee` در شرکت فعال وصل باشد (مسیر ادمین: کارمند هدف باید `User` داشته باشد)
4. خواندن `resumeFileKey` قبلی
5. `deleteUploadByKey` فایل قبلی
6. `person.update` با `resumeFileKey: saved.key` و `resume: null`

**نکته ترتیب عملیات:** فایل جدید قبل از به‌روزرسانی DB نوشته می‌شود؛ در خطا پس از نوشتن ممکن است فایل یتیم بماند. در خطا پس از حذف فایل قدیمی و قبل از `update`، DB می‌تواند به کلید حذف‌شده اشاره کند.

### ۳.۳. جریان حذف

1. بارگذاری `resumeFileKey`
2. حذف فیزیکی با `deleteUploadByKey`
3. `resumeFileKey: null` در DB

### ۳.۴. فرانت‌اند

- `frontend/src/components/profile/PersonResumeUpload.tsx` — آپلود/حذف با `FormData`، اعتبار حجم سمت کلاینت (۵ MB)
- `personResumeUploadPath` در `personCollectionsScope.ts` — self vs admin
- دانلود: `<a href={apiBase + resumeFile.url}>` بدون هدر Authorization

---

## ۴. مدل‌های Prisma مرتبط

### ۴.۱. `Person` (`persons`)

```prisma
resume         String?   @db.Text      // متن legacy
resumeFileKey  String?   @map("resume_file_key")
firstName      String    // اجباری در schema
lastName       String    // اجباری در schema
```

مایگریشن: `20261225100000_person_resume_file` — فقط اضافه شدن ستون `resume_file_key`.

### ۴.2. `Employee` (`employees`)

- `companyId` — شرکت کارمند؛ طبق طراحی **ثابت** (محدودیت DB)
- `employeeCode` — اختیاری؛ `@@unique([companyId, employeeCode])`
- `personId` — یکتا در سطح سیستم (حداکثر یک کارمند per person)

### ۴.3. `Company`

- `id` (UUID پایدار)، `name` — برای نام‌گذاری پوشه هدف مناسب است.

### ۴.4. مدل `File` (`files`)

- `storagePath`، `companyId` — برای رزومه پرسنل **استفاده نمی‌شود**؛ رزومه فقط روی `Person.resumeFileKey` است.

---

## ۵. نحوه ذخیره مسیر در دیتابیس

| فیلد | محتوا |
|------|--------|
| `persons.resume_file_key` | مسیر **نسبی** با `/` به عنوان جداکننده، مثال: `users/{userId}/resume/{uuid}.pdf` |
| مطلق سرور | ذخیره **نمی‌شود** |
| URL API | در پاسخ‌ها به صورت `/uploads/{key}` ساخته می‌شود (`person-basic.service`, `employee-person-collections.service`) |

ساخت کلید در `savePersonResumeFile`:

```js
path.relative(uploadDir, filepath).split(path.sep).join("/")
```

---

## ۶. تشخیص شرکت متعلق به کارمند

| سناریو | منبع `companyId` |
|--------|------------------|
| خودخدمت | `getAuthenticatedEmployee` — اولین `Employee` که `person.user.id === userId` و شرکت `isActive` |
| ادمین | `request.params.companyId` + `assertEmployeeInCompany(companyId, employeeId)` |
| مسیر فایل فعلی | **هیچ‌کدام** — فقط `userId` در `savePersonResumeFile` |

برای پیاده‌سازی هدف باید در زمان آپلود از DB خوانده شود: `employee.companyId`, `company.name`, `person.firstName/lastName`, `employee.employeeCode` — نه از body کاربر.

---

## ۷. احراز هویت و کنترل دسترسی

### ۷.۱. خودخدمت (`/api/me/profile/person/resume`)

- `preHandler`: `fastify.authenticate` فقط
- بدون چک `EMPLOYEES_*`؛ هر کاربر لاگین با پیوند کارمند معتبر می‌تواند رزومه **خود** را مدیریت کند

### ۷.۲. مسیر ادمین (`person-collections/resume`)

- `authenticate` + `requireGoalDefinitionTenantGate` + `requireOrganizationPermission(EMPLOYEES_WRITE|READ)`
- سرویس: `assertOrganizationPermission` — `COMPANY_ADMIN` یا `userHasPermission` (شامل **SUPER_ADMIN** در `userHasPermission`)
- **Tenant gate:** `assertTenantCompanyGate` فقط نقش/اسکوپ در همان `companyId` — **بدون** استثنای صریح SUPER_ADMIN؛ سوپرادمین بدون assignment در آن شرکت ممکن است ۴۰۳ بگیرد (رفتار موجود سایر routeهای شرکتی)

### ۷.۳. دسترسی به فایل استاتیک

پلاگین: `backend/src/plugins/static.js`

- `@fastify/static` کل `uploads/` را با prefix `/uploads/` سرو می‌کند
- تنها مسیر مسدود: `users/{userId}/media/` (۴۰۴)
- **`users/{userId}/resume/` مسدود نیست** → هر کسی با دانستن/حدس UUID کاربر و نام فایل می‌تواند دانلود کند
- بدون session، بدون چک شرکت، بدون RBAC

این با الزام Phase 4 («دانلود با کنترل Backend»، «بدون دسترسی عمومی مستقیم») **هم‌خوان نیست**.

### ۷.۴. `deleteUploadByKey`

```js
path.join(uploadDir, ...key.split("/"))
```

- اعتبارسنجی برای `..` یا کلید خارج از `uploads` **وجود ندارد** (ریسک اگر کلید از منبع غیرقابل اعتماد بیاید؛ امروز کلید فقط از `path.relative` تولید می‌شود).

---

## ۸. اعتبارسنجی فایل (حجم، فرمت، MIME)

| لایه | رزومه |
|------|--------|
| Multipart global (`multipart.js`) | حداکثر ۳۰ MB برای همه فایل‌ها |
| رزومه (`MAX_RESUME_BYTES`) | ۵ MB در stream |
| MIME مجاز | `application/pdf`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| پسوند ذخیره‌شده | از `file.filename` کلاینت (`path.extname`)، پیش‌فرض `.pdf` |
| نام فایل روی دیسک | `crypto.randomUUID() + ext` — نام اصلی کلاینت ذخیره **نمی‌شود** (فقط `originalFilename` در پاسخ API) |
| Magic bytes / هم‌خوانی ext-MIME | **نیست** |
| فرانت | `accept` و چک `file.size <= 5MB` |

خطاها: `UNSUPPORTED_RESUME_TYPE`, `RESUME_FILE_TOO_LARGE`, `FST_REQ_FILE_TOO_LARGE` → ۴۱۳ در error handler عمومی.

آپلود ناقص: stream با خطا → `fs.rm(filepath, { force: true })`؛ `file.file.truncated` هم فایل را حذف می‌کند. اگر DB بعد از نوشتن موفق fail شود، فایل روی دیسک می‌ماند ولی در DB ثبت نمی‌شود (یا برعکس در سناریوی حذف قدیمی — بخش ۳.۲).

---

## ۹. کارمند بدون نام

- در Prisma و API ایجاد/ویرایش کارمند، `firstName` و `lastName` **اجباری** هستند (`employee.route.js`, `person-basic.routes.js`).
- سناریوی «فقط `employeeCode`» در داده فعلی سیستم **پشتیبانی نمی‌شود** مگر تغییر آینده در قوانین دامنه؛ در پیاده‌سازی هدف باید برای نام خالی/placeholder در DB یا مهاجرت داده تصمیم گرفته شود.

---

## ۱۰. تغییر نام شرکت / کارمند (پیامد برای Phase 5)

- هویت فایل امروز: **`resume_file_key` در DB** (نه نام پوشه قابل خواندن).
- مسیر فیزیکی فعلی فقط به **`userId`** وابسته است — تغییر نام شخص یا شرکت رزومه را گم نمی‌کند.
- پس از مهاجرت به `{company-folder}/{employee-folder}/resume.ext`:
  - اگر پوشه‌ها از نام/کد **مشتق** شوند، تغییر نام شرکت یا کارمند مسیر DB و دیسک را **ناهمگام** می‌کند مگر سیاست «کلید پایدار + نام تزیینی» یا عدم rename خودکار پوشه.
- توصیه Audit: در نام پوشه شرکت حتماً **UUID شرکت**؛ در پوشه کارمند **کد پرسنلی** در انتها؛ تغییر `firstName/lastName` نباید بدون migration عمدی مسیر را عوض کند.

---

## ۱۱. تست‌های موجود

| مورد | وضعیت |
|------|--------|
| `person-profile.test.js` | mock؛ فیلد `resume: null`؛ **بدون** تست آپلود/حذف/استاتیک |
| تست اختصاصی رزومه / path traversal / tenancy | **وجود ندارد** |

لیست Phase 6 هنوز پوشش داده نشده است.

---

## ۱۲. شکاف با الزامات هدف (برای Phase 2–4)

| الزام | فاصله با وضع فعلی |
|------|---------------------|
| `uploads/{company}/resumes/{employee}/resume.{ext}` | مسیر `users/{userId}/resume/` |
| شناسه پایدار شرکت در پوشه | استفاده نمی‌شود |
| نام فایل ثابت `resume.{ext}` | UUID |
| سرویس مستقل مسیر از DB | منطق داخل `storage.savePersonResumeFile` |
| عدم پذیرش نام از ورودی کاربر | رعایت می‌شود برای مسیر؛ اما پارامترها `userId` هستند نه company/employee |
| دانلود با RBAC | استاتیک عمومی |
| مسدود کردن `/uploads` برای رزومه | فقط media مسدود است |
| بدون migration Prisma | کافی است (`resume_file_key` موجود) |
| عدم جابه‌جایی فایل قدیمی بدون برنامه | رعایت شود در Phase بعد |
| سایر uploads | `saveUploadFile` / avatar / listing جدا هستند — تغییر رزومه نباید آن‌ها را بزند |

---

## ۱۳. پیشنهادهای اولیه برای فازهای بعد (نیاز به تأیید)

1. **سرویس جدید** (مثلاً `resume-storage-path.service.js`): `buildResumeRelativeKey({ company, employee, person })` + sanitize segment + `path.join` + تست traversal.
2. **گسترش `savePersonResumeFile`** یا تابع مجزا که `directory` را از سرویس بالا بگیرد و نام فایل را `resume{ext}` کند؛ جایگزینی: حذف `resume.*` قبلی در همان پوشه یا overwrite همان نام.
3. **تراکنش منطقی:** نوشتن فایل موقت → به‌روزرسانی DB → حذف قدیمی؛ یا write + update در یک flow با rollback حذف فایل جدید.
4. **دانلود:** endpoint محافظت‌شده + مسدود کردن استاتیک برای `**/resumes/**` (مشابه `media`)، یا سرو Stream پس از `assertOrganizationPermission` / مالکیت self.
5. **مهاجرت داده:** اسکریپت یک‌باره که `resume_file_key` و فایل را منتقل کند؛ نگه‌داشتن کلید قدیمی تا زمان کپی موفق؛ فایل‌های orphan مثل نمونه محلی را گزارش جداگانه.
6. **کارمند بدون نام:** در صورت الزام محصول، شبیه‌سازی با `employeeCode`-only در سرویس مسیر حتی اگر نام همیشه پر باشد.

---

## ۱۴. فایل‌های کلیدی مرجع

| نقش | مسیر |
|-----|------|
| ذخیره فیزیکی رزومه | `backend/src/utils/storage.js` |
| آپلود/حذف دامنه | `backend/src/modules/person-profile/person-basic.service.js` |
| API خودخدمت | `backend/src/modules/person-profile/person-basic.routes.js` |
| API ادمین | `backend/src/modules/employee/employee-person-collections.*` |
| زمینه کارمند | `backend/src/modules/person-profile/personProfileContext.js` |
| استاتیک | `backend/src/plugins/static.js` |
| Schema | `backend/prisma/schema.prisma` (`Person`, `Employee`, `Company`) |
| UI | `frontend/src/components/profile/PersonResumeUpload.tsx` |

---

## ۱۵. نتیجه Phase 1

بررسی کامل شد. ساختار فعلی **user-centric** است، دسترسی دانلود **عمومی از طریق static** است، و مسیر شرکت/کارمند در فایل‌سیستم منعکس نمی‌شود. پیاده‌سازی هدف نیازمند سرویس مسیر، تغییر `savePersonResumeFile` / callers، سیاست دانلود امن، و برنامه مهاجرت اختیاری برای `resume_file_key` و فایل‌های موجود است — **بدون تغییر schema** در صورت استفاده از همان ستون برای کلید نسبی جدید.

**منتظر تأیید برای شروع Phase 2 و بعدی.**