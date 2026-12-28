/**
 * Phase 5 — controlled interval backfill (single transaction).
 * Usage: node scripts/execute-org-structure-backfill.mjs
 */
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { toDateOnly } from "../src/modules/profile-resolution/assignment-resolution.js";
import { intervalsOverlap } from "../src/modules/shared/date-interval.js";
import {
  DEPARTMENT_INTERVAL_KEYS,
  POSITION_INTERVAL_KEYS,
  departmentIntervalSnapshot,
  positionIntervalSnapshot,
  syncDepartmentStructureInterval,
  syncPositionStructureInterval,
} from "../src/modules/org-structure-temporal/structure-intervals.service.js";
import {
  buildDepartmentsAsOfView,
  buildPositionsAsOfView,
} from "../src/modules/org-structure-temporal/structural-as-of.service.js";
import { getOrgStructureOverview } from "../src/modules/org-structure/org-structure.service.js";

const COMPANY_ID = "d59904f7-7abb-482d-907c-a5eecb7bebd1";
const PLAN_PATH = "gozaresh-backfill-plan.json";
const VALID_FROM = "2026-12-26";
const AS_OF_VERIFY = "2026-12-27";

const prisma = new PrismaClient();

const snapshotsEqual = (left, right, keys) =>
  keys.every((key) => (left[key] ?? null) === (right[key] ?? null));

const fail = (message, details = null) => {
  const err = new Error(message);
  err.details = details;
  throw err;
};

const relationFingerprint = (rows) =>
  JSON.stringify(
    rows
      .map((r) => ({
        p: r.parentPositionId,
        c: r.childPositionId,
        primary: r.isPrimary,
      }))
      .sort((a, b) =>
        `${a.p}:${a.c}`.localeCompare(`${b.p}:${b.c}`),
      ),
  );

const plan = JSON.parse(readFileSync(PLAN_PATH, "utf8"));

if (plan.meta.companyId !== COMPANY_ID) {
  fail("Plan company ID mismatch", { plan: plan.meta.companyId, expected: COMPANY_ID });
}

const planDept = plan.records.filter((r) => r.entityType === "department");
const planPos = plan.records.filter((r) => r.entityType === "position");
if (plan.records.length !== 46 || planDept.length !== 24 || planPos.length !== 22) {
  fail("Plan record counts invalid", {
    total: plan.records.length,
    depts: planDept.length,
    positions: planPos.length,
  });
}

const report = {
  meta: {
    startedAt: new Date().toISOString(),
    companyId: COMPANY_ID,
    planPath: PLAN_PATH,
    validFrom: VALID_FROM,
  },
  preflight: {},
  execution: { inserted: 0, skipped: 0, validationFailures: 0 },
  postVerification: {},
  errors: [],
};

try {
  const company = await prisma.company.findUnique({
    where: { id: COMPANY_ID },
    select: { id: true, name: true },
  });
  if (!company) {
    fail("Company not found");
  }

  const planDeptIds = new Set(planDept.map((r) => r.entityId));
  const planPosIds = new Set(planPos.map((r) => r.entityId));

  const [liveDepts, livePos, existingDeptIv, existingPosIv, relationsBefore] =
    await Promise.all([
      prisma.department.findMany({
        where: { companyId: COMPANY_ID, status: "ACTIVE" },
      }),
      prisma.position.findMany({
        where: { companyId: COMPANY_ID, status: "ACTIVE" },
      }),
      prisma.departmentStructureInterval.findMany({
        where: { companyId: COMPANY_ID },
      }),
      prisma.positionStructureInterval.findMany({
        where: { companyId: COMPANY_ID },
      }),
      prisma.positionRelation.findMany({
        where: {
          companyId: COMPANY_ID,
          status: "ACTIVE",
          relationType: "MANAGERIAL",
        },
        select: {
          parentPositionId: true,
          childPositionId: true,
          isPrimary: true,
        },
      }),
    ]);

  report.preflight.liveActiveDepartments = liveDepts.length;
  report.preflight.liveActivePositions = livePos.length;
  report.preflight.existingDepartmentIntervals = existingDeptIv.length;
  report.preflight.existingPositionIntervals = existingPosIv.length;
  report.preflight.managerialRelationsBefore = relationsBefore.length;

  if (liveDepts.length !== 24 || livePos.length !== 22) {
    fail("Live ACTIVE counts differ from expected", {
      depts: liveDepts.length,
      positions: livePos.length,
    });
  }

  const liveDeptById = new Map(liveDepts.map((d) => [d.id, d]));
  const livePosById = new Map(livePos.map((p) => [p.id, p]));

  for (const id of planDeptIds) {
    if (!liveDeptById.has(id)) {
      fail(`Plan department id missing in live DB: ${id}`);
    }
  }
  for (const id of planPosIds) {
    if (!livePosById.has(id)) {
      fail(`Plan position id missing in live DB: ${id}`);
    }
  }
  for (const d of liveDepts) {
    if (!planDeptIds.has(d.id)) {
      fail(`Live department not in plan: ${d.id}`);
    }
  }
  for (const p of livePos) {
    if (!planPosIds.has(p.id)) {
      fail(`Live position not in plan: ${p.id}`);
    }
  }

  for (const rec of plan.records) {
    if (rec.proposedInterval.validFrom !== VALID_FROM) {
      fail("Plan validFrom changed", rec);
    }
    if (rec.proposedInterval.validTo !== null) {
      fail("Plan validTo must be null", rec);
    }

    if (rec.entityType === "department") {
      const live = liveDeptById.get(rec.entityId);
      const snap = departmentIntervalSnapshot(live);
      if (!snapshotsEqual(snap, rec.proposedInterval.snapshot, DEPARTMENT_INTERVAL_KEYS)) {
        fail("Department snapshot drift vs plan", {
          entityId: rec.entityId,
          live: snap,
          plan: rec.proposedInterval.snapshot,
        });
      }
      if (!snapshotsEqual(snap, live, DEPARTMENT_INTERVAL_KEYS)) {
        fail("Department snapshot vs live inconsistency", rec.entityId);
      }
    } else {
      const live = livePosById.get(rec.entityId);
      const snap = positionIntervalSnapshot(live);
      if (!snapshotsEqual(snap, rec.proposedInterval.snapshot, POSITION_INTERVAL_KEYS)) {
        fail("Position snapshot drift vs plan", {
          entityId: rec.entityId,
          live: snap,
          plan: rec.proposedInterval.snapshot,
        });
      }
    }
  }

  const assertExistingIntervalsSafe = (rows, entityIdField, keys, label) => {
    const byEntity = new Map();
    for (const row of rows) {
      const eid = row[entityIdField];
      if (!byEntity.has(eid)) {
        byEntity.set(eid, []);
      }
      byEntity.get(eid).push(row);
    }
    for (const [entityId, entityRows] of byEntity) {
      if (entityRows.length > 1) {
        fail(`Unexpected multiple ${label} intervals for entity`, { entityId, count: entityRows.length });
      }
      const row = entityRows[0];
      const rec = plan.records.find(
        (r) => r.entityId === entityId && r.entityType === (label === "department" ? "department" : "position"),
      );
      if (!rec) {
        fail(`Unexpected ${label} interval for unknown entity`, entityId);
      }
      const snap = { ...row };
      delete snap.id;
      delete snap.companyId;
      delete snap.departmentId;
      delete snap.positionId;
      delete snap.validFrom;
      delete snap.validTo;
      delete snap.recordedAt;
      const planned = rec.proposedInterval.snapshot;
      const compareKeys = label === "department" ? DEPARTMENT_INTERVAL_KEYS : POSITION_INTERVAL_KEYS;
      const fromRow = {};
      for (const k of compareKeys) {
        fromRow[k] = row[k] ?? null;
        if (k === "isSalesUnit" || k === "isManagerial") {
          fromRow[k] = row[k] === true;
        }
      }
      if (!snapshotsEqual(fromRow, planned, compareKeys)) {
        fail(`Existing ${label} interval conflicts with plan snapshot`, { entityId, fromRow, planned });
      }
      if (toDateOnly(row.validFrom) !== VALID_FROM) {
        fail(`Existing ${label} interval unexpected validFrom`, {
          entityId,
          validFrom: toDateOnly(row.validFrom),
        });
      }
      if (row.validTo != null) {
        fail(`Existing ${label} interval must be open`, entityId);
      }
    }
  };

  if (existingDeptIv.length > 0) {
    assertExistingIntervalsSafe(
      existingDeptIv,
      "departmentId",
      DEPARTMENT_INTERVAL_KEYS,
      "department",
    );
  }
  if (existingPosIv.length > 0) {
    assertExistingIntervalsSafe(
      existingPosIv,
      "positionId",
      POSITION_INTERVAL_KEYS,
      "position",
    );
  }

  const actorUser = await prisma.user.findFirst({
    where: {
      person: { employee: { companyId: COMPANY_ID } },
      companyRoles: {
        some: {
          companyId: COMPANY_ID,
          role: { code: "COMPANY_ADMIN" },
        },
      },
    },
    select: { id: true },
  });
  if (!actorUser) {
    const anyAdmin = await prisma.user.findFirst({
      where: { person: { employee: { companyId: COMPANY_ID } } },
      select: { id: true },
    });
    if (!anyAdmin) {
      fail("No user found for overview API verification");
    }
    report.preflight.overviewActorUserId = anyAdmin.id;
  } else {
    report.preflight.overviewActorUserId = actorUser.id;
  }

  const executionLog = [];

  await prisma.$transaction(async (tx) => {
    const deptBeforeIds = new Set(
      (
        await tx.departmentStructureInterval.findMany({
          where: { companyId: COMPANY_ID },
          select: { id: true },
        })
      ).map((r) => r.id),
    );
    const posBeforeIds = new Set(
      (
        await tx.positionStructureInterval.findMany({
          where: { companyId: COMPANY_ID },
          select: { id: true },
        })
      ).map((r) => r.id),
    );

    for (const rec of planDept) {
      const department = liveDeptById.get(rec.entityId);
      const beforeOpen = await tx.departmentStructureInterval.findFirst({
        where: {
          companyId: COMPANY_ID,
          departmentId: department.id,
          validTo: null,
        },
      });
      const result = await syncDepartmentStructureInterval(tx, {
        companyId: COMPANY_ID,
        department,
        effectiveFrom: VALID_FROM,
      });
      const afterNew = !deptBeforeIds.has(result.id);
      const skipped =
        beforeOpen != null &&
        beforeOpen.id === result.id &&
        snapshotsEqual(
          departmentIntervalSnapshot(department),
          {
            name: beforeOpen.name,
            parentId: beforeOpen.parentId,
            organizationalLevelId: beforeOpen.organizationalLevelId,
            managerPositionId: beforeOpen.managerPositionId,
            unitRole: beforeOpen.unitRole,
            isSalesUnit: beforeOpen.isSalesUnit === true,
            status: beforeOpen.status,
          },
          DEPARTMENT_INTERVAL_KEYS,
        );
      if (skipped) {
        report.execution.skipped += 1;
        executionLog.push({ type: "department", id: department.id, action: "skipped" });
      } else if (afterNew || !beforeOpen) {
        report.execution.inserted += 1;
        executionLog.push({ type: "department", id: department.id, action: "inserted", intervalId: result.id });
        deptBeforeIds.add(result.id);
      } else {
        fail("Department sync produced unexpected state", {
          departmentId: department.id,
          beforeOpen,
          resultId: result.id,
        });
      }
    }

    for (const rec of planPos) {
      const position = livePosById.get(rec.entityId);
      const beforeOpen = await tx.positionStructureInterval.findFirst({
        where: {
          companyId: COMPANY_ID,
          positionId: position.id,
          validTo: null,
        },
      });
      const result = await syncPositionStructureInterval(tx, {
        companyId: COMPANY_ID,
        position,
        effectiveFrom: VALID_FROM,
      });
      const afterNew = !posBeforeIds.has(result.id);
      const skipped =
        beforeOpen != null &&
        beforeOpen.id === result.id &&
        snapshotsEqual(
          positionIntervalSnapshot(position),
          {
            departmentId: beforeOpen.departmentId,
            title: beforeOpen.title,
            positionCode: beforeOpen.positionCode,
            purpose: beforeOpen.purpose,
            description: beforeOpen.description,
            positionType: beforeOpen.positionType,
            managementLevel: beforeOpen.managementLevel,
            capacity: beforeOpen.capacity,
            isManagerial: beforeOpen.isManagerial === true,
            status: beforeOpen.status,
          },
          POSITION_INTERVAL_KEYS,
        );
      if (skipped) {
        report.execution.skipped += 1;
        executionLog.push({ type: "position", id: position.id, action: "skipped" });
      } else if (afterNew || !beforeOpen) {
        report.execution.inserted += 1;
        executionLog.push({ type: "position", id: position.id, action: "inserted", intervalId: result.id });
        posBeforeIds.add(result.id);
      } else {
        fail("Position sync produced unexpected state", {
          positionId: position.id,
          beforeOpen,
          resultId: result.id,
        });
      }
    }

    const relInTx = await tx.positionRelation.findMany({
      where: {
        companyId: COMPANY_ID,
        status: "ACTIVE",
        relationType: "MANAGERIAL",
      },
      select: {
        parentPositionId: true,
        childPositionId: true,
        isPrimary: true,
      },
    });
    if (relationFingerprint(relInTx) !== relationFingerprint(relationsBefore)) {
      fail("MANAGERIAL relations changed inside transaction");
    }
  });

  report.execution.log = executionLog;

  const [deptIvCount, posIvCount, relationsAfter, deptIvAll, posIvAll] =
    await Promise.all([
      prisma.departmentStructureInterval.count({ where: { companyId: COMPANY_ID } }),
      prisma.positionStructureInterval.count({ where: { companyId: COMPANY_ID } }),
      prisma.positionRelation.findMany({
        where: {
          companyId: COMPANY_ID,
          status: "ACTIVE",
          relationType: "MANAGERIAL",
        },
        select: {
          parentPositionId: true,
          childPositionId: true,
          isPrimary: true,
        },
      }),
      prisma.departmentStructureInterval.findMany({ where: { companyId: COMPANY_ID } }),
      prisma.positionStructureInterval.findMany({ where: { companyId: COMPANY_ID } }),
    ]);

  report.postVerification.departmentIntervalCount = deptIvCount;
  report.postVerification.positionIntervalCount = posIvCount;
  report.postVerification.managerialRelationsAfter = relationsAfter.length;
  report.postVerification.relationsUnchanged =
    relationFingerprint(relationsAfter) === relationFingerprint(relationsBefore);

  for (const iv of deptIvAll) {
    const live = liveDeptById.get(iv.departmentId);
    const snap = departmentIntervalSnapshot(live);
    const fromIv = {
      name: iv.name,
      parentId: iv.parentId,
      organizationalLevelId: iv.organizationalLevelId,
      managerPositionId: iv.managerPositionId,
      unitRole: iv.unitRole,
      isSalesUnit: iv.isSalesUnit === true,
      status: iv.status,
    };
    if (!snapshotsEqual(snap, fromIv, DEPARTMENT_INTERVAL_KEYS)) {
      fail("Post-check department snapshot mismatch", iv.departmentId);
    }
  }
  for (const iv of posIvAll) {
    const live = livePosById.get(iv.positionId);
    const snap = positionIntervalSnapshot(live);
    const fromIv = {
      departmentId: iv.departmentId,
      title: iv.title,
      positionCode: iv.positionCode,
      purpose: iv.purpose,
      description: iv.description,
      positionType: iv.positionType,
      managementLevel: iv.managementLevel,
      capacity: iv.capacity,
      isManagerial: iv.isManagerial === true,
      status: iv.status,
    };
    if (!snapshotsEqual(snap, fromIv, POSITION_INTERVAL_KEYS)) {
      fail("Post-check position snapshot mismatch", iv.positionId);
    }
  }

  const overlapErrors = [];
  const checkOverlaps = (rows, entityField) => {
    const by = new Map();
    for (const row of rows) {
      const k = row[entityField];
      if (!by.has(k)) {
        by.set(k, []);
      }
      by.get(k).push(row);
    }
    for (const [, list] of by) {
      if (list.length <= 1) {
        continue;
      }
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          if (intervalsOverlap(list[i], list[j])) {
            overlapErrors.push({ a: list[i].id, b: list[j].id });
          }
        }
      }
    }
  };
  checkOverlaps(deptIvAll, "departmentId");
  checkOverlaps(posIvAll, "positionId");
  report.postVerification.overlapPairs = overlapErrors.length;
  if (overlapErrors.length > 0) {
    fail("Overlapping intervals detected", overlapErrors);
  }

  if (deptIvCount !== 24 || posIvCount !== 22) {
    fail("Interval counts after backfill incorrect", { deptIvCount, posIvCount });
  }

  const overviewDepts = await buildDepartmentsAsOfView(prisma, {
    companyId: COMPANY_ID,
    asOfDate: AS_OF_VERIFY,
    statusFilter: "ACTIVE",
  });
  const overviewPos = await buildPositionsAsOfView(prisma, {
    companyId: COMPANY_ID,
    asOfDate: AS_OF_VERIFY,
    statusFilter: "ACTIVE",
  });

  const overviewApi = await getOrgStructureOverview(prisma, {
    companyId: COMPANY_ID,
    actorUserId: report.preflight.overviewActorUserId,
    asOfDate: AS_OF_VERIFY,
  });

  report.postVerification.asOfDate = AS_OF_VERIFY;
  report.postVerification.buildDepartmentsAsOfViewCount = overviewDepts.length;
  report.postVerification.buildPositionsAsOfViewCount = overviewPos.length;
  report.postVerification.overviewApiDepartmentCount = overviewApi.departments?.length ?? 0;
  report.postVerification.overviewApiPositionCount = overviewApi.positions?.length ?? 0;

  const rootDepts = overviewDepts.filter((d) => d.parentId == null);
  const ceoDept = overviewDepts.find((d) => d.name === "دفتر مدیرعامل");
  const ceoPos = overviewPos.find((p) => p.positionCode === "CEO");

  report.postVerification.rootDepartmentCount = rootDepts.length;
  report.postVerification.ceoDepartmentPresent = Boolean(ceoDept);
  report.postVerification.ceoPositionPresent = Boolean(ceoPos);
  report.postVerification.overviewOk =
    overviewDepts.length === 24 &&
    overviewPos.length === 22 &&
    report.postVerification.overviewApiDepartmentCount === 24 &&
    report.postVerification.overviewApiPositionCount === 22;

  report.meta.completedAt = new Date().toISOString();
  report.meta.success = true;

  writeFileSync(
    "gozaresh-backfill-execution.json",
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    "gozaresh-backfill-execution.md",
    buildMd(report, company),
    "utf8",
  );

  console.log("SUCCESS");
  console.log("inserted:", report.execution.inserted, "skipped:", report.execution.skipped);
  console.log("overview OK:", report.postVerification.overviewOk);
} catch (error) {
  report.meta.completedAt = new Date().toISOString();
  report.meta.success = false;
  report.errors.push({
    message: error.message,
    details: error.details ?? null,
  });
  writeFileSync(
    "gozaresh-backfill-execution.json",
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    "gozaresh-backfill-execution.md",
    `# Backfill execution FAILED\n\n${error.message}\n\n\`\`\`json\n${JSON.stringify(error.details, null, 2)}\n\`\`\`\n`,
    "utf8",
  );
  console.error("FAILED:", error.message);
  if (error.details) {
    console.error(JSON.stringify(error.details, null, 2));
  }
  process.exit(1);
} finally {
  await prisma.$disconnect();
}

function buildMd(report, company) {
  const p = report.postVerification;
  const e = report.execution;
  return `# اجرای Backfill ساختار سازمانی

**شرکت:** ${company?.name ?? COMPANY_ID}  
**موفق:** ${report.meta.success ? "بله" : "خیر"}  
**شروع:** ${report.meta.startedAt}  
**پایان:** ${report.meta.completedAt}

## نتایج اجرا

| متریک | مقدار |
|--------|--------|
| Inserted | ${e.inserted} |
| Skipped | ${e.skipped} |
| Validation failures | ${e.validationFailures} |

## تأیید پس از اجرا

| بررسی | نتیجه |
|--------|--------|
| Department intervals | ${p.departmentIntervalCount} |
| Position intervals | ${p.positionIntervalCount} |
| روابط MANAGERIAL بدون تغییر | ${p.relationsUnchanged ? "بله" : "خیر"} (${p.managerialRelationsAfter}) |
| هم‌پوشایی interval | ${p.overlapPairs} جفت |
| overview API (${p.asOfDate}) | ${p.overviewApiDepartmentCount} واحد / ${p.overviewApiPositionCount} پست |
| overview OK | ${p.overviewOk ? "بله" : "خیر"} |
| ریشه واحد (بدون parent) | ${p.rootDepartmentCount} |
| دفتر مدیرعامل / پست CEO | ${p.ceoDepartmentPresent && p.ceoPositionPresent ? "بله" : "خیر"} |

## هشدارهای باقی‌مانده

همان ۲ هشدار مرحله ۴ (پست بدون primary MANAGERIAL: مدیرعامل، کارشناس بازاریابی) — بر backfill اثر ندارد.
`;
}