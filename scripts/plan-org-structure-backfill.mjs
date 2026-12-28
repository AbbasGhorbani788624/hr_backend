/**
 * Phase 4 — PLAN ONLY: proposed initial structure intervals (no DB writes).
 * Usage: AUDIT_COMPANY_ID=<uuid> node scripts/plan-org-structure-backfill.mjs
 */
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { toDateOnly } from "../src/modules/profile-resolution/assignment-resolution.js";
import {
  DEPARTMENT_INTERVAL_KEYS,
  POSITION_INTERVAL_KEYS,
  departmentIntervalSnapshot,
  positionIntervalSnapshot,
} from "../src/modules/org-structure-temporal/structure-intervals.service.js";

const COMPANY_ID =
  process.env.AUDIT_COMPANY_ID?.trim() ||
  "d59904f7-7abb-482d-907c-a5eecb7bebd1";

const prisma = new PrismaClient();

const proposedValidFrom = (createdAt) => ({
  candidate: "created_at",
  toDateOnly_ISO_UTC: toDateOnly(createdAt),
  migrationSqlEquivalent:
    "((created_at AT TIME ZONE 'UTC')::date) — for typical timestamptz same calendar day as toDateOnly(Date)",
  parseDateForStorage: toDateOnly(createdAt),
  timezoneNote:
    "Backend toDateOnly(Date) uses value.toISOString().slice(0,10) (UTC calendar). Iran local evening can differ from Tehran calendar today in UI picker by one day; backfill uses created_at UTC date per migration backfill convention.",
});

try {
  const company = await prisma.company.findUnique({
    where: { id: COMPANY_ID },
    select: { id: true, name: true },
  });
  if (!company) {
    throw new Error("Company not found");
  }

  const [departments, positions, existingDeptIv, existingPosIv] =
    await Promise.all([
      prisma.department.findMany({
        where: { companyId: COMPANY_ID, status: "ACTIVE" },
        select: {
          id: true,
          companyId: true,
          name: true,
          parentId: true,
          organizationalLevelId: true,
          managerPositionId: true,
          unitRole: true,
          isSalesUnit: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { name: "asc" },
      }),
      prisma.position.findMany({
        where: { companyId: COMPANY_ID, status: "ACTIVE" },
        select: {
          id: true,
          companyId: true,
          departmentId: true,
          positionCode: true,
          title: true,
          purpose: true,
          description: true,
          positionType: true,
          managementLevel: true,
          capacity: true,
          isManagerial: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { title: "asc" },
      }),
      prisma.departmentStructureInterval.findMany({
        where: { companyId: COMPANY_ID },
      }),
      prisma.positionStructureInterval.findMany({
        where: { companyId: COMPANY_ID },
      }),
    ]);

  const relations = await prisma.positionRelation.findMany({
    where: { companyId: COMPANY_ID, status: "ACTIVE", relationType: "MANAGERIAL" },
    select: {
      parentPositionId: true,
      childPositionId: true,
      isPrimary: true,
    },
  });

  const deptIds = new Set(departments.map((d) => d.id));
  const posIds = new Set(positions.map((p) => p.id));
  const levelIds = new Set(
    (
      await prisma.departmentOrganizationalLevel.findMany({
        where: { companyId: COMPANY_ID },
        select: { id: true },
      })
    ).map((l) => l.id),
  );

  const errors = [];
  if (existingDeptIv.length > 0 || existingPosIv.length > 0) {
    errors.push({
      code: "EXISTING_INTERVALS",
      message:
        "Company already has interval rows; blind backfill must not run without idempotent rules.",
      departmentIntervalCount: existingDeptIv.length,
      positionIntervalCount: existingPosIv.length,
    });
  }

  const deptRecords = [];
  for (const dept of departments) {
    const vf = proposedValidFrom(dept.createdAt);
    const snapshot = departmentIntervalSnapshot(dept);
    const validation = {
      canPropose: true,
      errors: [],
      warnings: [],
    };

    if (dept.parentId != null && !deptIds.has(dept.parentId)) {
      validation.canPropose = false;
      validation.errors.push("parentId not in active department set");
    }
    if (
      dept.organizationalLevelId != null &&
      !levelIds.has(dept.organizationalLevelId)
    ) {
      validation.canPropose = false;
      validation.errors.push("organizationalLevelId invalid for company");
    }
    if (dept.managerPositionId != null && !posIds.has(dept.managerPositionId)) {
      validation.canPropose = false;
      validation.errors.push("managerPositionId not in active position set");
    }

    deptRecords.push({
      entityType: "department",
      entityId: dept.id,
      displayName: dept.name,
      companyId: dept.companyId,
      liveStatus: dept.status,
      created_at: dept.createdAt.toISOString(),
      updated_at: dept.updatedAt.toISOString(),
      proposedInterval: {
        constructible: validation.canPropose,
        validFrom: vf.parseDateForStorage,
        validFromPolicy: vf,
        validTo: null,
        status: snapshot.status,
        snapshot,
        snapshotKeys: DEPARTMENT_INTERVAL_KEYS,
        storedValidFromAs: `parseDate('${vf.parseDateForStorage}') → UTC midnight date column`,
      },
      validation,
      idempotencyKey: `dept:${dept.id}:open:${vf.parseDateForStorage}`,
    });
  }

  const posRecords = [];
  for (const pos of positions) {
    const vf = proposedValidFrom(pos.createdAt);
    const snapshot = positionIntervalSnapshot(pos);
    const validation = {
      canPropose: true,
      errors: [],
      warnings: [],
    };

    if (pos.departmentId != null && !deptIds.has(pos.departmentId)) {
      validation.canPropose = false;
      validation.errors.push("departmentId not in active department set");
    }
    const primaryParent = relations.filter(
      (r) => r.childPositionId === pos.id && r.isPrimary,
    );
    if (primaryParent.length > 1) {
      validation.warnings.push("multiple primary MANAGERIAL parents in live data");
    }
    if (primaryParent.length === 0) {
      validation.warnings.push(
        "no primary MANAGERIAL parent; interval still allowed (position_relations unchanged)",
      );
    }

    posRecords.push({
      entityType: "position",
      entityId: pos.id,
      displayName: pos.title,
      companyId: pos.companyId,
      liveStatus: pos.status,
      created_at: pos.createdAt.toISOString(),
      updated_at: pos.updatedAt.toISOString(),
      proposedInterval: {
        constructible: validation.canPropose,
        validFrom: vf.parseDateForStorage,
        validFromPolicy: vf,
        validTo: null,
        status: snapshot.status,
        snapshot,
        snapshotKeys: POSITION_INTERVAL_KEYS,
        storedValidFromAs: `parseDate('${vf.parseDateForStorage}') → UTC midnight date column`,
      },
      validation,
      idempotencyKey: `pos:${pos.id}:open:${vf.parseDateForStorage}`,
    });
  }

  const allProposed = [...deptRecords, ...posRecords];
  const allConstructible = allProposed.every(
    (r) => r.proposedInterval.constructible && r.validation.errors.length === 0,
  );

  const plan = {
    meta: {
      generatedAt: new Date().toISOString(),
      phase: "4-PLAN-ONLY",
      companyId: company.id,
      companyName: company.name,
      recordCount: allProposed.length,
      departmentCount: deptRecords.length,
      positionCount: posRecords.length,
      noDatabaseWrites: true,
    },
    globalValidation: {
      oneInitialIntervalPerEntity: {
        pass:
          deptRecords.length === departments.length &&
          posRecords.length === positions.length,
        note: "Exactly one proposed open interval per live ACTIVE entity.",
      },
      overlapWithExisting: {
        pass: existingDeptIv.length === 0 && existingPosIv.length === 0,
        existingDepartmentIntervals: existingDeptIv.length,
        existingPositionIntervals: existingPosIv.length,
      },
      departmentHierarchyParentIds: {
        pass: deptRecords.every((r) => r.validation.errors.length === 0),
      },
      positionDepartmentIds: {
        pass: posRecords.every((r) => r.validation.errors.length === 0),
      },
      statusFromLiveSnapshot: {
        pass: true,
        note: "status taken from department.status / position.status via snapshot helpers.",
      },
      managerialRelations: {
        pass: true,
        note: "Backfill does not modify position_relations; overview uses intervals + listActiveManagerialRelations.",
        activeManagerialRelationCount: relations.length,
      },
      positionsWithoutManagerAllowed: { pass: true },
      blockingErrors: errors,
    },
    idempotencyPolicy: {
      preconditions: [
        "Abort entire run if any unexpected interval exists for company (unless dry-run reconcile mode).",
        "Per entity: if open interval (validTo null) exists with identical snapshot (DEPARTMENT_INTERVAL_KEYS / POSITION_INTERVAL_KEYS), SKIP create.",
        "Per entity: if open interval exists with different snapshot → STOP with conflict (no silent overwrite).",
        "Per entity: if closed intervals exist → do not insert duplicate open row without explicit repair policy.",
      ],
      recommendedImplementation:
        "Use syncDepartmentStructureInterval / syncPositionStructureInterval with effectiveFrom = proposed validFrom inside transaction, OR INSERT only when findOpenInterval returns null.",
      rerunnable: "Second run should no-op when open intervals already match live snapshot.",
    },
    records: allProposed,
    summary: {
      allFortySixUnambiguous: allConstructible && errors.length === 0,
      constructibleCount: allProposed.filter((r) => r.proposedInterval.constructible)
        .length,
      withWarnings: allProposed.filter((r) => r.validation.warnings.length > 0)
        .length,
      withErrors: allProposed.filter((r) => r.validation.errors.length > 0).length,
      uniqueValidFromDates: [...new Set(allProposed.map((r) => r.proposedInterval.validFrom))],
    },
  };

  writeFileSync(
    "gozaresh-backfill-plan.json",
    `${JSON.stringify(plan, null, 2)}\n`,
    "utf8",
  );

  writeFileSync(
    "gozaresh-backfill-plan.md",
    buildMarkdown(plan, company),
    "utf8",
  );

  console.log(`Wrote gozaresh-backfill-plan.json (${plan.records.length} records)`);
  console.log("Wrote gozaresh-backfill-plan.md");
  console.log("allFortySixUnambiguous:", plan.summary.allFortySixUnambiguous);
} finally {
  await prisma.$disconnect();
}

function buildMarkdown(plan, company) {
  const s = plan.summary;
  return `# طرح ترمیم Structure Intervals (فقط پیش‌نمایش)

**شرکت:** ${company.name} (\`${company.id}\`)  
**تاریخ تولید طرح:** ${plan.meta.generatedAt}  
**وضعیت:** PLAN ONLY — هیچ INSERT/UPDATE اجرا نشده است.

## خلاصه مدیریتی

- **${plan.meta.departmentCount}** واحد ACTIVE و **${plan.meta.positionCount}** پست ACTIVE بدون interval تاریخی.
- برای هر موجودیت **یک** interval باز (\`validTo = null\`) پیشنهاد شده که snapshot آن از \`departmentIntervalSnapshot\` / \`positionIntervalSnapshot\` گرفته شده است.
- **قابل ترمیم بدون ابهام:** ${s.allFortySixUnambiguous ? "**بله — هر ۴۶ رکورد**" : "**خیر**"} (${s.constructibleCount}/۴۶ constructible، ${s.withErrors} خطا، ${s.withWarnings} هشدار).

## سیاست تاریخ مؤثر (\`validFrom\`)

| موضوع | سیاست پیشنهادی |
|--------|----------------|
| منبع | \`created_at\` ردیف زنده |
| تبدیل در JS | \`toDateOnly(createdAt)\` → \`Date.toISOString().slice(0,10)\` (**تقویم UTC**) — \`assignment-resolution.js\` |
| ذخیره در DB | \`parseDate(validFrom)\` → \`YYYY-MM-DDT00:00:00.000Z\` — \`utils/dates.js\` |
| معادل migration قدیمی | \`((created_at AT TIME ZONE 'UTC')::date)\` |
| \`validTo\` | \`null\` (بازه باز) |
| یکتا بودن تاریخ در راتور | \`uniqueValidFromDates\`: ${JSON.stringify(s.uniqueValidFromDates)} |

## کنترل صحت

| کنترل | نتیجه |
|--------|--------|
| یک interval اولیه per entity | ${plan.globalValidation.oneInitialIntervalPerEntity.pass ? "✓" : "✗"} |
| هم‌پوشانی با interval موجود | ${plan.globalValidation.overlapWithExisting.pass ? "✓" : "✗"} |
| سلسله‌مراتب واحد (parentId) | ${plan.globalValidation.departmentHierarchyParentIds.pass ? "✓" : "✗"} |
| departmentId پست‌ها | ${plan.globalValidation.positionDepartmentIds.pass ? "✓" : "✗"} |
| روابط مدیریتی | ${plan.globalValidation.managerialRelations.note} (تعداد: ${plan.globalValidation.managerialRelations.activeManagerialRelationCount}) |
| پست بدون مدیر | مجاز |

## Idempotency

${plan.idempotencyPolicy.preconditions.map((p) => `- ${p}`).join("\n")}

**پیاده‌سازی پیشنهادی:** ${plan.idempotencyPolicy.recommendedImplementation}

## ریسک‌ها

1. اجرای seed بدون sync در آینده — ساختار زنده و تاریخی دوباره ناهم‌تراز می‌شوند (interval حذف نمی‌شود، ولی موجودیت **جدید** بدون interval می‌ماند).
2. \`asOfDate\` overview باید ≥ \`validFrom\` باشد تا موجودیت دیده شود (برای راتور با \`validFrom\` از created_at در ۲۰۲۶-۱۲-۲۶، تاریخ ۲۰۲۶-۱۲-۲۷ OK است).
3. INSERT غیر idempotent → overlap per entity.

## اصلاح معماری Seed (پیشنهاد — اجرا نشده)

**مسیر فعلی:** \`seed/index.js\` — \`tx.department.upsert\`, \`tx.position.upsert\`, \`tx.department.update\` (مدیر واحد) **بدون** \`sync*StructureInterval\`.

| گزینه | توصیه |
|--------|--------|
| **A. sync بعد از upsert/update در همان tx** | **پیشنهاد اصلی** — \`effectiveFrom: toDateOnly(entity.createdAt)\` برای اولین sync |
| **B. createDepartment / createPosition** | یکپارچه با API؛ نیاز به actor و تغییر بیشتر seed |
| **C. فقط backfill دستی** | برای dev کافی نیست |

## مراحل اجرا (پس از تأیید شما)

1. Pre-check: interval شرکت = ۰ (یا حالت idempotent).
2. تراکنش: sync یا INSERT مطابق \`gozaresh-backfill-plan.json\`.
3. \`audit-org-structure-intervals.mjs\` با \`asOfDate\` مناسب.
4. PR جدا برای seed + sync.

## جزئیات

همه snapshotها و validationها در \`gozaresh-backfill-plan.json\` → \`records\`.
`;
}