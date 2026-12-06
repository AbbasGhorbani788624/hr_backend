# HR Frontend UI/UX Blueprint — V1

**Purpose:** Single executable specification for redesigning the HR frontend (React + Vite + TypeScript + Tailwind) and for generating screens in **v0.app**.  
**Sources:** `docs/FRONTEND_INTEGRATION_AUDIT.md`, UI/UX V1 from product discussions (glossary, onboarding, page map).  
**Rules:** Only **implemented** backend APIs are wired; unimplemented capabilities are explicitly marked **بعد از بک‌اند** or **خارج از MVP**.

**Stack (current):** React 19, Vite 8, TypeScript, TanStack Query, Axios (`withCredentials`), Tailwind 4, React Router 8 — **not Next.js**.

---

## Glossary (الزام copy در UI)

| Internal / API | فارسی UI |
|----------------|----------|
| Department | **واحد سازمانی** |
| Position | **پست** |
| Job | **شغل** |
| workDepartmentId | **واحد کاری** |
| EntityProfile | **نسخهٔ انتظارات** |
| profile-resolution | **تصویر یکپارچه کارمند** (ادمین) / **انتظار من** (کارمند) |
| effective-competencies | **شایستگی‌های مؤثر** |
| propagation | **انتشار از واحد به پست‌ها** |
| provenance | **منشأ** — دکمه: **چرا این سطح؟** |
| EmployeeCompetency | **ارزیابی رسمی** |
| person profile (`/api/me`) | **ثبت خود من** |
| Snapshot | **تصویر زمان ثبت** |
| Override (Phase 12) | **— در UI نیست** |

**Forbidden in user copy:** EntityProfile, Resolution, Propagation, junction, merge, Override.

---

# بخش اول — Product Architecture

## 1.1 Users & roles

| Persona | شناسایی فرانت (امروز) | Scope UI |
|---------|------------------------|----------|
| **Super Admin** | `companyRoles` با `SUPER_ADMIN` یا مسیر admin | `/admin/companies`, `/admin/profile` |
| **Company Admin** | `COMPANY_ADMIN` | Shell اصلی HR (MVP) |
| **Employee** | `EMPLOYEE` + person | **ثبت خود من** + انتظار read-only (فاز بعد MVP) |
| **Custom role** | نقش سفارشی با permission | **MVP:** مثل COMPANY_ADMIN یا مخفی — تا `GET /auth/me` permissions **وجود ندارد** |

## 1.2 Application shells

```
Super Admin App          Company Admin App              Employee App (post-MVP polish)
/admin/*                 /* + /settings/*               /me/* (subset)
```

**MVP:** Company Admin shell کامل؛ Super Admin موجود حفظ شود؛ Employee فقط «ثبت خود من» موجود (`/profile`) تا اتصال resolve.

## 1.3 Main navigation (Company Admin — حداکثر ۸ آیتم)

| # | Label | Route | Submodule |
|---|--------|-------|-----------|
| 1 | نمای کلی | `/` | راه‌انداز + اقدامات |
| 2 | ساختار سازمانی | `/organization` | درخت واحد، سطوح سازمانی |
| 3 | پست‌ها و مشاغل | `/workforce` | تب پست / تب شغل / ارتباط P–J |
| 4 | کارکنان | `/employees` | لیست، جزئیات، انتساب |
| 5 | بانک شایستگی‌ها | `/competencies` | دسته + فهرست + سطوح |
| 6 | اهداف و انتظارات | `/expectations` | ۵ کارت سطح + نسخه + انتشار + مؤثر |
| 7 | ارزیابی عملکرد | `/evaluations` | چرخه‌ها، تخصیص، snapshot |
| — | تنظیمات | `/settings` | شرکت، نقش‌ها (زیرمنو) |

**Not in main menu:** Audit (زیر تنظیمات › پیشرفته)، مقایسه نسخه، asOfDate سراسری.

## 1.4 Module relationships (conceptual)

```text
Company Settings
Banک شایستگی ──► نسخهٔ انتظارات (entity-profiles) ──► انتشار واحد
       │                      │
       ▼                      ▼
واحد سازمانی ◄── واحد کاری ──► کارمند ◄── پست / شغل ◄── P–J link
       │                      │
       └──────────► تصویر یکپارچه / شایستگی‌های مؤثر
                              │
                    ارزیابی رسمی (جدول جدا)
                    ثبت خود من (/me)
```

## 1.5 Primary user journeys

1. **راه‌اندازی شرکت** — راه‌انداز ۷ مرحله (client-side) تا اولین `profile-resolution` با شایستگی.
2. **سازمان** — واحد → پست (در واحد) → شغل → لینک P–J.
3. **افراد** — کارمند → انتساب admin (پست + واحد کاری + شغل).
4. **انتظار** — یک نسخهٔ انتظارات فعال (ترجیح واحد یا پست) → submit/apply.
5. **درک نتیجه** — جزئیات کارمند → تب انتظار سازمان → «چرا این سطح؟».
6. **ارزیابی** — چرخه → تخصیص → **تصویر زمان ثبت**.

## 1.6 MVP vs later

| MVP (V1) | Post-MVP |
|----------|----------|
| Shell + راه‌انداز + `companyId` یکسان | Employee home با انتظار من |
| Company settings, بانک شایستگی | Audit log UI |
| Organization + P–J + Positions/Jobs CRUD | Goals/alignments UI کامل |
| Employees + admin assignments | Custom role menu by permission |
| Expectations: یک scope + full workflow | هر ۵ scope + compare versions |
| Employee details + profile-resolution | Effective-only explorer page |
| Propagation create/list/cancel | Organizational levels heavy UX |
| Evaluations: list cycle + create + snapshot capture | Peer workflows UI |
| Roles: list permissions + assign (admin) | AI apply (`aiRunId`) |
| حذف وابستگی UI به `PUT /company/.../competencies` برای **مسیر انتظارات** | Legacy junction edit (optional admin tool) |

**خارج از MVP / بک‌اند:** استثنای شایستگی (Phase 12), HTTP AI, onboarding aggregate API.

---

# بخش دوم — Design System

## 2.1 Typography

- **Font:** `Vazirmatn`, fallback `Tahoma`, `sans-serif`.
- **Root:** `dir="rtl"`, `lang="fa"`.
- **Scale:** `text-2xl` page title · `text-sm` subtitle/helper · `text-base` body · `text-xs` table meta.
- **Weight:** 600 titles · 400 body · 500 labels.

## 2.2 Color tokens (semantic — مقادیر hex از تم فعلی پروژه پر شوند)

| Token | Usage |
|-------|--------|
| `primary` | CTA اصلی |
| `primary-foreground` | متن روی primary |
| `background` | `#F8FAFC` or theme |
| `surface` | cards |
| `muted` | read-only blocks (انتظار سازمان) |
| `border` | جدول/کارت |
| `success` | مرحله تکمیل / فعال |
| `warning` | پیش‌نویس / ناقص |
| `danger` | حذف / لغو |
| `text-primary` | عناوین |
| `text-secondary` | توضیح |

**Suggestion if unset:** primary `#2563EB`, accent/teal `#0D9488` (optional for links only).

## 2.3 Spacing & layout

- Page padding: `p-4 md:p-6`
- Content max width: `max-w-6xl mx-auto`
- Section gap: `gap-6`
- Card padding: `p-4 md:p-5`
- Form field gap: `gap-3`

## 2.4 Sidebar & header

- **Sidebar:** راست، عرض `72` collapsed icon-only / `256` expanded؛ sticky.
- **Header:** breadcrumb چپ (در RTL بالای محتوا)، نام شرکت + انتخاب شرکت (اگر چند `companyRoles`)، دکمه خروج.
- **Company switcher:** فقط اگر `companyRoles.length > 1`؛ otherwise auto-select.

## 2.5 Components

| Component | Spec |
|-----------|------|
| **Button** | variants: `primary` (یکی per view), `secondary`, `ghost`, `danger`; min height 40px |
| **Input** | label بالا، helper زیر، خطا قرمز |
| **Table** | TanStack Table؛ ستون‌های ضروری فقط؛ actions در `⋯` |
| **Drawer** | راست، `480px` — منشأ شایستگی، جزئیات واحد |
| **Modal** | confirm مخرب، فعال‌سازی نسخه |
| **Wizard** | Stepper افقی، حداکثر ۵ قدم |
| **Badge** | وضعیت نسخه (ثابت واژگان) |
| **EmptyState** | یک جمله + یک دکمه CTA |
| **Skeleton** | برای جدول و کارت |

## 2.6 Status badges (fixed copy)

`پیش‌نویس` · `در انتظار تأیید` · `فعال` · `جایگزین‌شده` · `رد شده` · `غیرفعال`

## 2.7 Responsive

- **md+:** sidebar + two-column org map.
- **sm:** sidebar overlay؛ جدول → کارت stack.
- Tables horizontal scroll allowed with sticky first column (نام).

## 2.8 RTL

- Icons directional (chevrons flip).
- Drawer از راست.
- Stepper راست به چپ.

## 2.9 Shared composites (build once)

`AppShell`, `PageHeader`, `StatusBadge`, `EmptyState`, `LoadingBlock`, `ConfirmDialog`, `JobPositionSplit`, `RelationshipStrip`, `CompetencyWhyDrawer`, `ExpectationTable`, `SetupStepCard`, `ScopeCard`, `WizardStepper`.

---

# بخش سوم — Page Blueprints

**Legend:** Perm = backend catalog / role; envelope `data` unless noted.

---

## 3.1 Login

| Item | Spec |
|------|------|
| **Goal** | ورود امن |
| **Users** | همه |
| **Layout** | مرکز، لوگو، کارت فرم |
| **Components** | Input identifier/password، Button primary، لینک فراموشی (اختیاری placeholder) |
| **Data** | — |
| **Actions** | ورود |
| **Drawer/Modal** | — |
| **Empty** | — |
| **Loading** | دکمه spinner |
| **Error** | `message` از API |
| **APIs** | `POST /api/auth/login` → سپس `GET /api/auth/me` |
| **Nav** | در → `/` or `/admin/companies`؛ Super Admin redirect |

---

## 3.2 Dashboard & Onboarding

| Item | Spec |
|------|------|
| **Goal** | بداند از کجا شروع کند؛ قدم بعدی |
| **Users** | COMPANY_ADMIN |
| **Layout** | `PageHeader` + `SetupStepCard` grid + ستون «نیاز به اقدام» |
| **Components** | ۷ مرحله قفل‌شونده؛ کارت میانبر؛ لیست نسخه‌های `PENDING_APPROVAL` (وقتی API وصل شد) |
| **Data** | وضعیت هر مرحله (client-computed) |
| **Actions** | ادامه هر مرحله |
| **Modal** | — |
| **Empty** | همه تکمیل → پیام تبریک + لینک کارمند نمونه |
| **Loading** | skeleton cards |
| **Error** | per-fetch toast |
| **APIs (هیچ aggregate نیست)** | `GET /api/company/profile`؛ `GET /companies/:id/competencies?page=1`؛ `GET /companies/:id/departments`؛ `GET /api/company/positions`؛ `GET /api/company/jobs`؛ `GET .../position-job-requirements`؛ `GET .../employees`؛ `GET .../entity-profiles?scope=...`؛ optional `profile-resolution` |
| **Nav** | هر کارت → route مربوط |

**مراحل راه‌انداز (ثابت):** ۱ شرکت ۲ بانک ۳ واحد ۴ پست/شغل/P–J ۵ کارمند+انتساب ۶ نسخه فعال ۷ پیش‌نمایش کارمند.

---

## 3.3 Company Settings

| Item | Spec |
|------|------|
| **Goal** | اطلاعات و راهبرد شرکت (متن Company) — نه اهداف entity |
| **Users** | COMPANY_ADMIN (+ perm `company_profile.*`) |
| **Layout** | تب‌ها: عمومی \| راهبرد |
| **Components** | `CompanyProfileFields` style forms |
| **Actions** | ذخیره |
| **Empty** | — |
| **APIs** | `GET/PATCH /api/company/profile` |
| **Nav** | Settings menu |

**Note:** برای چندشرکتی، آینده: همسان‌سازی با `:companyId` — **امروز فقط legacy**.

---

## 3.4 Organization Structure

| Item | Spec |
|------|------|
| **Goal** | درخت واحدها و جزئیات |
| **Users** | COMPANY_ADMIN (`departments.read/write`) |
| **Layout** | 40% درخت \| 60% جزئیات |
| **Components** | Tree, detail form, manager picker (پست) |
| **Data** | name, code, parent, managerPosition, organizationalLevel |
| **Actions** | افزودن واحد، ویرایش، حذف، تعیین مدیر |
| **Drawer** | انتخاب پست مدیر |
| **Empty** | «اولین واحد را بسازید» |
| **APIs** | `GET/POST /companies/:id/departments`؛ `GET/PATCH/DELETE .../:id`؛ `PUT .../manager`؛ optional `GET .../manager?asOfDate`؛ `.../department-organizational-levels` |
| **Nav** | از dashboard step 3؛ لینک به انتظارات واحد |

**Rule:** شغل در درخت **نمایش داده نشود**.

---

## 3.5 Positions

| Item | Spec |
|------|------|
| **Goal** | CRUD پست‌های سازمانی |
| **Users** | `positions.read/write` |
| **Layout** | جدول + `PositionForm` modal |
| **Data** | title, unit, code, status, type |
| **Actions** | create, edit, delete |
| **Empty** | CTA + hint ساخت واحد |
| **APIs** | `GET/POST/PATCH/DELETE /api/company/positions` |
| **Nav** | `/workforce?tab=positions` |

**MVP product rule:** **عدم** نمایش `PUT .../competencies` در مسیر اصلی؛ انتظار شایستگی از `/expectations` scope POSITION.

---

## 3.6 Jobs

| Item | Spec |
|------|------|
| **Goal** | CRUD مشاغل (مستقل از پست) |
| **Users** | `jobs.read/write` |
| **Layout** | تب دوم در `/workforce` |
| **APIs** | `GET/POST/PATCH/DELETE /api/company/jobs` |
| **Nav** | `/workforce?tab=jobs` |

---

## 3.7 Position–Job Relationships

| Item | Spec |
|------|------|
| **Goal** | لینک زمانی پست–شغل |
| **Users** | tenant + positions write (service) |
| **Layout** | داخل جزئیات پست: جدول لینک‌ها؛ یا تب سوم workforce |
| **Data** | job title, validFrom, validTo, isPrimary |
| **Actions** | add, patch, end, soft delete |
| **Modal** | create link + تاریخ |
| **APIs** | `GET/POST /companies/:id/position-job-requirements`؛ `PATCH/POST end/DELETE :linkId`؛ query `asOfDate`, `includeHistory` |
| **Nav** | پست detail \| workforce tab links |

---

## 3.8 Competency Bank

| Item | Spec |
|------|------|
| **Goal** | دسته‌ها، شایستگی‌ها، ۵ سطح با عنوان |
| **Users** | competencies / categories permissions |
| **Layout** | چپ دسته \| راست لیست \| panel سطوح |
| **APIs** | categories: `/api/company/competency-categories`؛ competencies: `/companies/:id/competencies`؛ levels: `/company/competencies/:id/levels` |
| **Nav** | `/competencies` |

---

## 3.9 Employees

| Item | Spec |
|------|------|
| **Goal** | لیست و ایجاد کارمند |
| **Users** | `employees.read/write` |
| **Layout** | جدول + جستجو + FAB ایجاد |
| **Data** | نام، کد، وضعیت، پست/شغل (اگر denormalized بعداً) |
| **APIs** | `GET/POST /companies/:id/employees`؛ PATCH username/password |
| **Nav** | `/employees` → detail |

---

## 3.10 Employee Details

| Item | Spec |
|------|------|
| **Goal** | تصویر واحد کارمند برای ادمین |
| **Users** | admin + perm resolve |
| **Layout** | `RelationshipStrip` + تب‌ها |
| **Tabs** | **انتظار سازمان** (primary) \| ثبت خود (لینک/readonly) \| ارزیابی رسمی \| انتساب‌ها |
| **Components** | `ExpectationTable`, `CompetencyWhyDrawer` |
| **Actions** | «چرا این سطح؟»؛ نمای تاریخی (switch `asOfDate` در هدر تب — پیشرفته) |
| **APIs** | `GET .../profile-resolution?asOfDate`؛ optional `effective-competencies`؛ `GET employee-competencies?employeeId=` |
| **Nav** | core MVP exit criterion |

**۳ ستون در دسکتاپ؛ تب در موبایل.**

---

## 3.11 Employee Assignments

| Item | Spec |
|------|------|
| **Goal** | انتساب admin پست/شغل + **واحد کاری** |
| **Users** | `employees.write` |
| **Layout** | ویزارد ۳ مرحله یا تب در Employee Details |
| **Components** | `JobPositionSplit`, date pickers (Persian) |
| **Helper** | واحد کاری: «برای شایستگی واحد و انتشار» |
| **APIs** | `POST/PATCH/POST end .../position-assignments`؛ `.../job-assignments` |
| **Nav** | employee detail tab |

**Legacy (self):** `/me/profile/person/positions|jobs` — مسیر کارمند، نه جایگزین admin در MVP ادمین.

---

## 3.12 Expectations Management

| Item | Spec |
|------|------|
| **Goal** | نسخهٔ انتظارات پنج سطح (UI: ۵ کارت) |
| **Users** | goal-definition actor per scope |
| **Layout** | صفحه `ScopeCard` × 5 → drill-down نسخه |
| **Subpages** | لیست نسخه؛ ویرایش شایستگی (ویزارد)； اهداف (post-MVP tab) |
| **Actions** | create draft, PUT lines, submit, reject, apply |
| **Modal** | apply warning (نسخه قبلی غیرفعال) |
| **Badge** | وضعیت نسخه |
| **Banner** | «پیش‌نویس هنوز روی کارمندان اعمال نشده» |
| **APIs** | full `entity-profiles` family؛ `PUT competency-lines` uses `expectedLevelId` (COMPANY/DEPARTMENT) or `requiredLevelId` (POSITION/JOB/EMPLOYEE) |
| **Nav** | `/expectations` |

---

## 3.13 Competency Propagation

| Item | Spec |
|------|------|
| **Goal** | انتشار از واحد به پست‌ها |
| **Users** | `competency.propagation.read/write` |
| **Layout** | داخل expectations: واحد انتخاب → فرم + preview |
| **Actions** | create, patch, cancel |
| **APIs** | `/companies/:id/departments/:deptId/competency-propagations` (+ preview, positions index) |
| **Nav** | expectations › واحد › انتشار |

---

## 3.14 Effective Competencies

| Item | Spec |
|------|------|
| **Goal** | تست merge بدون full resolve |
| **Users** | `competency.effective.read` |
| **Layout** | انتخاب کارمند یا پست + جدول + چرا |
| **APIs** | `GET .../employees/:id/effective-competencies`؛ `.../positions/:id/effective-competencies` |
| **Nav** | expectations sub-page **یا** embedded در employee tab |

---

## 3.15 Evaluations

| Item | Spec |
|------|------|
| **Goal** | چرخه، تخصیص، **تصویر زمان ثبت** |
| **Users** | `evaluation.cycles.*`, `assignments.*`, `snapshot.capture` |
| **Layout** | لیست کارت چرخه → detail → assignments table |
| **Actions** | create cycle, patch status, cancel, create assignment, capture snapshot |
| **Label** | snapshot = «تصویر زمان ثبت» — not live sync |
| **APIs** | `/evaluation-cycles`, `/evaluation-assignments/:id/profile-snapshot` (+ query flags) |
| **Nav** | `/evaluations` |

---

## 3.16 Roles & Permissions

| Item | Spec |
|------|------|
| **Goal** | نقش سفارشی و کدهای permission |
| **Users** | COMPANY_ADMIN only (`assertCompanyAdmin`) |
| **Layout** | جدول نقش + checkbox permissions |
| **APIs** | `GET /companies/:id/permissions`؛ `GET/POST /roles`؛ `PUT /roles/:id/permissions` |
| **Nav** | `/settings/roles` |

---

# بخش چهارم — User Flows (Mermaid)

## 4.1 راه‌اندازی شرکت (end-to-end)

```mermaid
flowchart TD
  A[ورود] --> B[تکمیل پروفایل شرکت]
  B --> C[بانک شایستگی]
  C --> D[واحد سازمانی]
  D --> E[پست و شغل]
  E --> F[لینک P-J]
  F --> G[کارمند + انتساب]
  G --> H[نسخه انتظارات ACTIVE]
  H --> I[profile-resolution]
  I --> J{گیج نشد؟}
  J -->|بله| K[MVP کامل]
```

## 4.2 ایجاد واحد سازمانی

```mermaid
sequenceDiagram
  participant U as ادمین
  participant UI as ساختار سازمانی
  participant API as /departments
  U->>UI: افزودن واحد
  UI->>API: POST departments
  API-->>UI: واحد جدید
  opt مدیر
    U->>UI: تعیین مدیر
    UI->>API: PUT .../manager
  end
```

## 4.3 پست، شغل، ارتباط

```mermaid
flowchart LR
  P[POST پست] --> PJ[POST P-J requirement]
  J[POST شغل] --> PJ
  PJ --> V[validFrom/validTo]
```

## 4.4 کارمند و انتساب

```mermaid
flowchart TD
  E[POST employees] --> PA[POST position-assignments]
  PA --> WD[workDepartmentId]
  E --> JA[POST job-assignments]
  PA --> PR[profile-resolution]
  JA --> PR
```

## 4.5 مدیریت شایستگی‌های مستقل مدیر و AI

```mermaid
flowchart LR
  C[POST entity-profiles: MANAGER یا AI] --> L[PUT competency-lines: فقط منبع پروفایل]
  L --> S[POST competency-section/submit]
  S --> AP[POST apply همان نسخه]
```

نسخه‌های MANAGER و AI برای یک مالک مستقل‌اند؛ فعال‌سازی یا تولید مجدد AI نسخه‌ها و خطوط MANAGER را تغییر نمی‌دهد. تا زمان اتصال سرویس تولید، خروجی AI خالی می‌ماند و دادهٔ آزمایشی به‌عنوان خروجی واقعی ثبت نمی‌شود.

## 4.6 Submit و Apply

```mermaid
stateDiagram-v2
  [*] --> پیش‌نویس
  پیش‌نویس --> در_انتظار_تأیید: submit
  در_انتظار_تأیید --> فعال: apply
  در_انتظار_تأیید --> پیش‌نویس: reject
  فعال --> جایگزین‌شده: apply نسخه جدید
```

## 4.7 انتشار از واحد

```mermaid
flowchart TD
  A[نسخه واحد ACTIVE] --> B[POST propagation]
  B --> C[preview positions]
  C --> D[ACTIVE propagation]
  D --> E[INHERITED در resolve]
```

## 4.8 شایستگی مؤثر و منشأ

```mermaid
flowchart TD
  R[GET profile-resolution] --> M[merge MAX_LEVEL]
  M --> T[ExpectationTable]
  T --> D[CompetencyWhyDrawer provenance]
```

## 4.9 چرخه ارزیابی و Snapshot

```mermaid
sequenceDiagram
  participant HR as HR
  participant API as evaluations
  HR->>API: POST evaluation-cycles
  HR->>API: POST .../assignments
  HR->>API: POST .../profile-snapshot
  Note over API: JSON frozen at capture
```

---

# بخش پنجم — API Integration Specification

**Global contract**

- Success: `{ success: true, message: string, data: T }`
- Error: `{ success: false, message: string, code?: string, details?: object, errors?: array }`
- Auth: cookie JWT; client refresh via `POST /api/auth/refresh`
- Tenant: prefer **`/api/companies/:companyId/...`** + `companyId` from `auth/me.companyRoles[0].companyId` (or picker)

## 5.1 Per-page API matrix

| Page | Endpoints (method) | Query / body (key) | Permission / gate |
|------|-------------------|--------------------|-------------------|
| Login | `POST /auth/login` | `identifier`, `password` | public |
| Dashboard | multiple GET | — | mixed |
| Company settings | `GET/PATCH /company/profile` | patch fields schema | `company_profile.*` + tenant |
| Organization | `GET/POST /companies/:id/departments` | page, parentId, search | tenant + dept perms |
| Positions | `/company/positions` CRUD | body: title, departmentId, … | positions.* |
| Jobs | `/company/jobs` CRUD | | jobs.* |
| P–J | `.../position-job-requirements` | validFrom, validTo, positionId, jobId | tenant + service |
| Competency bank | categories + competencies + levels | | catalog perms |
| Employees | `.../employees` GET/POST | person, user, employee | employees.* |
| Employee detail | `.../profile-resolution` | `asOfDate` | resolve auth |
| Assignments | `.../position-assignments`, `job-assignments` | workDepartmentId, startDate | employees.write |
| Expectations | entity-profiles family | scope, owner ids, competencies[] | tenant + scope actor |
| Propagation | `.../competency-propagations` | scopeMode, sourceProfileId | propagation.* |
| Effective | `.../effective-competencies` | `asOfDate` | `competency.effective.read` |
| Evaluations | cycles + assignments + snapshot | snapshot query flags | evaluation.* |
| Roles | permissions, roles | permissionCodes[] | company admin |

## 5.2 `profile-resolution` response (consumer UI)

Use fields from service (no invented shape):

- `data.context` — assignments, primary position/job, work department
- `data.competencies[]` — `data.levelId`, `provenance.contributions[]`, `mergeRule`
- `data.goals[]`, `data.employeeHumanInput`
- Drawer maps `contributions[]` to **منشأ** labels (شرکت، واحد، انتشار، پست، شغل، فرد)

## 5.3 Error handling (frontend)

- Use `getApiErrorMessage(error, fallback)` pattern (existing).
- 401 → refresh once → login.
- 403/409 tenant → toast + company picker.
- 422 validation → field errors if `errors` present.

## 5.4 Dependencies between APIs

| Before | After |
|--------|--------|
| competencies + levels | PUT competency-lines |
| department | propagation, workDepartment on assignment |
| position, job | P–J, assignments |
| employee + assignments | profile-resolution meaningful |
| entity-profile ACTIVE | propagation sourceProfileId |
| ACTIVE expectations | snapshot meaningful |

---

# بخش ششم — Frontend Architecture (React + Vite)

## 6.1 Route structure (proposed)

```text
/login
/admin/companies
/admin/profile
/                          → Dashboard
/organization
/workforce                 → ?tab=positions|jobs|links
/competencies
/employees
/employees/:employeeId
/expectations
/expectations/:scope/:ownerId
/evaluations
/evaluations/:cycleId
/settings/company
/settings/roles
/profile                     → employee self (existing)
```

## 6.2 Layout structure

```
src/
  layouts/
    CompanyAdminLayout.tsx   # sidebar + header + outlet
    SuperAdminLayout.tsx
  pages/                     # one per blueprint section
  features/
    organization/
    workforce/
    competencies/
    employees/
    expectations/
    evaluations/
    settings/
  components/ui/             # design system
  lib/
    api.ts                   # existing axios
    companyContext.tsx       # NEW: selectedCompanyId
  hooks/
    useCompanyId.ts
    useOnboardingStatus.ts   # composes GETs
```

## 6.3 TanStack Query strategy

- Key prefix: `['company', companyId, domain, ...]`
- `enabled: !!companyId`
- Mutations invalidate minimal sets (e.g. assignments → `['company', id, 'employees', empId, 'resolution']`)

## 6.4 Auth context (extend, no backend change)

- Keep `AuthContext`; add `selectedCompanyId` + `setSelectedCompanyId`.
- `hasAnyRole` until permissions API exists.
- `CompanyGuard` wrapper for routes needing tenant.

## 6.5 Permission guard (MVP)

- If `COMPANY_ADMIN` → show all admin menus.
- Else → hide admin settings / evaluations write (coarse) until API permissions on `me`.

## 6.6 Forms

- Yup schemas colocated (`features/*/schema.ts`) matching route body schemas where possible.
- Persian dates: existing `PersianDatePicker`.

---

# بخش هفتم — Implementation Roadmap

| Sprint | Deliverable | APIs | Acceptance |
|--------|-------------|------|------------|
| **S0** | Design system components + `CompanyContext` | auth/me | Storybook or one showcase page |
| **S1** | Login hardening + Dashboard onboarding | login, profile, probes | 7 steps navigate correctly |
| **S2** | Organization UI | departments/* | CRUD unit + tree |
| **S3** | Workforce positions/jobs/P–J | company positions/jobs + P–J | link with dates |
| **S4** | Competency bank refactor | use `:companyId` consistently | existing parity |
| **S5** | Employees list + create | employees | |
| **S6** | Admin assignments wizard | assignment admin routes | workDepartment visible |
| **S7** | Expectations DEPARTMENT workflow | entity-profiles | one ACTIVE apply |
| **S8** | Employee details + Why drawer | profile-resolution | provenance UI |
| **S9** | Propagation + effective tab | propagation, effective | inherited visible |
| **S10** | Evaluations MVP | evaluation-cycles, snapshot | capture once |
| **S11** | Roles settings | roles, permissions | assign codes |
| **MVP done** | — | — | Admin path step 1–7 green |

**Tests:** RTL snapshot optional؛ manual QA checklist from audit؛ E2E later against `matrix-e2e` backend tests as reference data.

---

# بخش هشتم — v0.app Prompt Strategy

## 8.1 What to feed v0

1. This document sections **2 (Design System)** + **3 (target page)**.
2. `Glossary` table (no English jargon in labels).
3. One **API block** from section 5 for that page only.
4. Screenshot of current component if migrating (`Button`, colors).
5. Explicit: **RTL, Vazirmatn, Persian labels**.

## 8.2 Build order in v0

1. Design system primitives (Button, Input, Badge, Card, PageHeader).
2. `AppShell` sidebar (۸ آیتم فارسی).
3. Dashboard onboarding cards.
4. Organization split view.
5. Workforce tabs.
6. Expectations ScopeCard grid.
7. Employee detail 3-column **انتظار سازمان**.
8. Evaluations cycle card list.

## 8.3 Module prompt template (copy for v0)

```text
Build a RTL Persian HR admin screen using React + Tailwind (not Next.js).
Font: Vazirmatn. dir=rtl.
Design tokens: primary blue CTA, muted background for read-only expectation blocks.
Page: [NAME from blueprint 3.x]
User: COMPANY_ADMIN.
Components: [list from blueprint].
Do NOT use: EntityProfile, Resolution, Propagation in user-visible text.
Use glossary: پست، شغل، واحد سازمانی، واحد کاری، نسخه انتظارات، منشأ.
Mock data only; wire placeholders as comments /* API: GET ... */.
Layout: max-w-6xl, sidebar on the right.
```

## 8.4 Constraints to state in every v0 prompt

- No Next.js / no app router.
- No competency override UI.
- No AI buttons.
- No UUID in tables (show names).
- One primary button per view.
- Status badges use fixed Persian list.

## 8.5 Design system consistency

- Import shared class names: `btn-primary`, `badge-warning`, etc. in `index.css` once; v0 generates matching utilities.
- After each v0 export, extract to `components/ui` and reuse—do not fork styles per page.

---

# ضمیمه — تصمیمات و محدوده

## A. تصمیمات قطعی معماری

1. **مسیر ادمین:** انتظارات فقط via **نسخهٔ انتظارات** (entity-profiles)، نه `PUT /company/.../competencies` in primary UX.
2. **`companyId` explicit** on all new calls under `/api/companies/:companyId`.
3. **۳ لایه داده جدا در UI:** انتظار سازمان | ثبت خود | ارزیابی رسمی.
4. **منوی ۸ آیتم**؛ اصطلاحات glossary.
5. **MVP exit:** `profile-resolution` با drawer منشأ روی یک کارمند واقعی.

## B. نیاز به تصمیم محصول

| ID | Question |
|----|----------|
| P-1 | آیا `PUT position/job competencies` به‌عنوان ابزار «سریع» در advanced settings بماند؟ |
| P-2 | چندشرکتی: اجبار company picker همیشه vs فقط وقتی length>1؟ |
| P-3 | Goals tab در expectations در MVP یا S10+؟ |
| P-4 | Employee portal در MVP فقط `/profile` موجود یا home جدید؟ |
| P-5 | حذف کامل صفحهٔ effective جدا vs embed در employee/expectations |

## C. ناقص بک‌اند (UI نسازید)

- Competency override (Phase 12)
- AI public routes / worker
- `GET /auth/me` permissions
- Onboarding aggregate API
- PositionPermission grants API

## D. محدوده MVP

**In:** S0–S8 اجباری؛ S9 propagation توصیه‌شده؛ S10–S11 می‌تواند فاز 1.1 باشد اگر زمان کم است.

**Out:** Override, AI, audit UI, compare entity versions, full 5-scope parity day one.

## E. ترتیب دقیق پرامپت‌های v0.app

| Order | v0 prompt target | Blueprint ref |
|-------|------------------|---------------|
| 1 | Buttons, Input, Badge, Card, PageHeader | §2 |
| 2 | AppShell + sidebar 8 items | §1.3, §6.2 |
| 3 | Dashboard SetupStepCard × 7 | §3.2 |
| 4 | Organization tree + detail | §3.4 |
| 5 | Workforce tabs (positions table, jobs table) | §3.5–3.6 |
| 6 | P–J table inside position detail | §3.7 |
| 7 | Competency bank split | §3.8 |
| 8 | Employees table + create wizard shell | §3.9, §3.11 |
| 9 | Employee detail — tab انتظار + Why drawer mock | §3.10 |
| 10 | Expectations 5 ScopeCards | §3.12 |
| 11 | Expectations version editor wizard | §3.12 |
| 12 | Propagation form + preview table | §3.13 |
| 13 | Evaluations cycle list + assignment row | §3.15 |
| 14 | Roles checkbox matrix | §3.16 |
| 15 | Company settings tabs | §3.3 |

---

**References**

- `docs/FRONTEND_INTEGRATION_AUDIT.md`
- `docs/MATRIX_COMPLETION_PLAYBOOK.md`
- `docs/PHASE_12_COMPETENCY_OVERRIDE_SPEC.md` (not in MVP)
- `e:\hr\frontend\src\` (current routes)

*Document only — no code or database changes.*