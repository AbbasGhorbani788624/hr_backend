/**
 * Phase 2 — read-only audit: live departments/positions vs structure intervals.
 *
 * Usage (both env vars required):
 *   set AUDIT_COMPANY_ID=<uuid>
 *   set AUDIT_AS_OF=YYYY-MM-DD
 *   node scripts/audit-org-structure-intervals.mjs
 *
 * Optional: AUDIT_OUTPUT=path\to\report.json (default: gozaresh-interval-audit.json in cwd)
 *
 * No INSERT/UPDATE/DELETE. Imports the same date/interval helpers as the API.
 */
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { toDateOnly } from "../src/modules/profile-resolution/assignment-resolution.js";
import {
  intervalsOverlap,
  isIntervalValidOnDate,
} from "../src/modules/shared/date-interval.js";
import {
  DEPARTMENT_INTERVAL_KEYS,
  POSITION_INTERVAL_KEYS,
  departmentIntervalSnapshot,
  findIntervalOnDate,
  listDepartmentIntervalsOnDate,
  listPositionIntervalsOnDate,
  positionIntervalSnapshot,
} from "../src/modules/org-structure-temporal/structure-intervals.service.js";

const prisma = new PrismaClient();

/** Mirrors structure-intervals.service.js pickRowsValidOnDate (not exported). */
const pickRowsValidOnDate = (rows, asOfDate, entityIdField) => {
  const asOf = toDateOnly(asOfDate);
  const byEntity = new Map();
  for (const row of rows) {
    if (!isIntervalValidOnDate(row, asOf)) {
      continue;
    }
    const entityKey = row[entityIdField];
    if (entityKey == null || entityKey === "") {
      continue;
    }
    const existing = byEntity.get(entityKey);
    if (!existing || toDateOnly(row.validFrom) > toDateOnly(existing.validFrom)) {
      byEntity.set(entityKey, row);
    }
  }
  return [...byEntity.values()];
};

const snapshotsEqual = (left, right, keys) =>
  keys.every((key) => {
    const a = left[key] ?? null;
    const b = right[key] ?? null;
    return a === b;
  });

const diffSnapshotKeys = (liveSnap, intervalRow, keys) => {
  const diffs = [];
  for (const key of keys) {
    const a = liveSnap[key] ?? null;
    const b = intervalRow[key] ?? null;
    if (a !== b) {
      diffs.push({ field: key, live: a, historical: b });
    }
  }
  return diffs;
};

/** Pairs of interval rows that half-open overlap (date-interval.intervalsOverlap). */
const listOverlappingIntervalPairs = (entityIntervals) => {
  const pairs = [];
  const list = entityIntervals;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (intervalsOverlap(list[i], list[j])) {
        pairs.push({
          intervalIdA: list[i].id,
          intervalIdB: list[j].id,
          validFromA: toDateOnly(list[i].validFrom),
          validToA: list[i].validTo ? toDateOnly(list[i].validTo) : null,
          validFromB: toDateOnly(list[j].validFrom),
          validToB: list[j].validTo ? toDateOnly(list[j].validTo) : null,
        });
      }
    }
  }
  return pairs;
};

/**
 * When multiple intervals are valid on asOf with the same max validFrom, pickRows
 * keeps the first in findMany iteration order (does not use recordedAt).
 */
const pickAmbiguityOnDate = (entityIntervals, entityIdField, entityId, asOfDate) => {
  const asOf = toDateOnly(asOfDate);
  const validOnDate = entityIntervals.filter(
    (row) =>
      row[entityIdField] === entityId && isIntervalValidOnDate(row, asOf),
  );
  if (validOnDate.length <= 1) {
    return { ambiguous: false, tiedIntervalIds: [], maxValidFrom: null };
  }
  const maxValidFrom = validOnDate.reduce(
    (max, row) =>
      toDateOnly(row.validFrom) > max ? toDateOnly(row.validFrom) : max,
    toDateOnly(validOnDate[0].validFrom),
  );
  const tied = validOnDate.filter(
    (row) => toDateOnly(row.validFrom) === maxValidFrom,
  );
  return {
    ambiguous: tied.length > 1,
    tiedIntervalIds: tied.map((r) => r.id),
    maxValidFrom,
  };
};

const classifyTemporalState = (entityIntervals, entityIdField, entityId, asOfDate) => {
  const mine = entityIntervals.filter((r) => r[entityIdField] === entityId);
  const asOf = toDateOnly(asOfDate);

  if (mine.length === 0) {
    return { primary: "NO_INTERVAL", tags: ["NO_INTERVAL"] };
  }

  const tags = [];
  const validOnDate = mine.filter((r) => isIntervalValidOnDate(r, asOf));
  const anyFuture = mine.some((r) => toDateOnly(r.validFrom) > asOf);
  const anyExpiredOnlyRow = mine.some(
    (r) => r.validTo != null && toDateOnly(r.validTo) <= asOf,
  );
  const inactiveOnDate = validOnDate.filter((r) => r.status !== "ACTIVE");
  const activeOnDate = validOnDate.filter((r) => r.status === "ACTIVE");

  if (anyFuture) {
    tags.push("HAS_FUTURE_INTERVAL");
  }
  if (anyExpiredOnlyRow) {
    tags.push("HAS_EXPIRED_INTERVAL");
  }
  if (validOnDate.length === 0 && mine.every((r) => toDateOnly(r.validFrom) > asOf)) {
    tags.push("FUTURE_ONLY");
  }
  if (
    validOnDate.length === 0 &&
    mine.every((r) => r.validTo != null && toDateOnly(r.validTo) <= asOf)
  ) {
    tags.push("EXPIRED_ONLY");
  }
  if (validOnDate.length === 0 && !tags.includes("FUTURE_ONLY") && !tags.includes("EXPIRED_ONLY")) {
    tags.push("NO_VALID_ON_AS_OF");
  }
  if (inactiveOnDate.length > 0) {
    tags.push("INACTIVE_VALID_ON_AS_OF");
  }
  if (activeOnDate.length > 0) {
    tags.push("ACTIVE_VALID_ON_AS_OF");
  }
  if (validOnDate.length > 1) {
    tags.push("MULTIPLE_VALID_ON_AS_OF");
  }

  let primary = "OTHER";
  if (mine.length === 0) {
    primary = "NO_INTERVAL";
  } else if (tags.includes("FUTURE_ONLY")) {
    primary = "FUTURE_ONLY";
  } else if (tags.includes("EXPIRED_ONLY")) {
    primary = "EXPIRED_ONLY";
  } else if (tags.includes("NO_VALID_ON_AS_OF")) {
    primary = "NO_VALID_ON_AS_OF";
  } else if (activeOnDate.length > 0) {
    primary = "ACTIVE_VALID_ON_AS_OF";
  } else if (inactiveOnDate.length > 0) {
    primary = "INACTIVE_ON_AS_OF";
  }

  return { primary, tags: [...new Set(tags)] };
};

const formatIntervalBrief = (row) =>
  row
    ? {
        intervalId: row.id,
        validFrom: toDateOnly(row.validFrom),
        validTo: row.validTo ? toDateOnly(row.validTo) : null,
        status: row.status,
        recordedAt:
          row.recordedAt instanceof Date ? row.recordedAt.toISOString() : row.recordedAt,
      }
    : null;

const requireEnv = (name) => {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`خطا: متغیر محیطی اجباری ${name} تنظیم نشده است.`);
    process.exit(1);
  }
  return value;
};

const companyId = requireEnv("AUDIT_COMPANY_ID");
const asOfDate = requireEnv("AUDIT_AS_OF");
if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
  console.error("خطا: AUDIT_AS_OF باید YYYY-MM-DD باشد.");
  process.exit(1);
}

const outputPath =
  process.env.AUDIT_OUTPUT?.trim() || "gozaresh-interval-audit.json";

try {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true },
  });
  if (!company) {
    console.error(`شرکت با id=${companyId} یافت نشد.`);
    process.exit(1);
  }

  const [liveDepartments, livePositions, deptIntervals, posIntervals] =
    await Promise.all([
      prisma.department.findMany({
        where: { companyId, status: "ACTIVE" },
        orderBy: { name: "asc" },
      }),
      prisma.position.findMany({
        where: { companyId, status: "ACTIVE" },
        orderBy: { title: "asc" },
      }),
      prisma.departmentStructureInterval.findMany({
        where: { companyId },
        orderBy: [{ departmentId: "asc" }, { validFrom: "desc" }],
      }),
      prisma.positionStructureInterval.findMany({
        where: { companyId },
        orderBy: [{ positionId: "asc" }, { validFrom: "desc" }],
      }),
    ]);

  const [overviewDepts, overviewPositions, pickedDepts, pickedPositions] =
    await Promise.all([
      listDepartmentIntervalsOnDate(prisma, {
        companyId,
        asOfDate,
        statusFilter: "ACTIVE",
      }),
      listPositionIntervalsOnDate(prisma, {
        companyId,
        asOfDate,
        statusFilter: "ACTIVE",
      }),
      listDepartmentIntervalsOnDate(prisma, {
        companyId,
        asOfDate,
        statusFilter: null,
      }),
      listPositionIntervalsOnDate(prisma, {
        companyId,
        asOfDate,
        statusFilter: null,
      }),
    ]);

  const pickedDeptById = new Map(pickedDepts.map((r) => [r.departmentId, r]));
  const pickedPosById = new Map(pickedPositions.map((r) => [r.positionId, r]));

  const assertPickListMatchesRecomputed = (allRows, listPicked, entityIdField) => {
    const recomputed = pickRowsValidOnDate(allRows, asOfDate, entityIdField);
    if (recomputed.length !== listPicked.length) {
      return false;
    }
    const byEntity = new Map(listPicked.map((r) => [r[entityIdField], r.id]));
    return recomputed.every((row) => byEntity.get(row[entityIdField]) === row.id);
  };

  const pickIntegrityOk =
    assertPickListMatchesRecomputed(
      deptIntervals,
      pickedDepts,
      "departmentId",
    ) &&
    assertPickListMatchesRecomputed(
      posIntervals,
      pickedPositions,
      "positionId",
    );

  const categoryBuckets = {
    departments: {
      NO_INTERVAL: [],
      FUTURE_ONLY: [],
      EXPIRED_ONLY: [],
      NO_VALID_ON_AS_OF: [],
      INACTIVE_ON_AS_OF: [],
      ACTIVE_VALID_ON_AS_OF: [],
      OTHER: [],
    },
    positions: {
      NO_INTERVAL: [],
      FUTURE_ONLY: [],
      EXPIRED_ONLY: [],
      NO_VALID_ON_AS_OF: [],
      INACTIVE_ON_AS_OF: [],
      ACTIVE_VALID_ON_AS_OF: [],
      OTHER: [],
    },
  };

  const overlapReports = { departments: [], positions: [] };
  const pickVsFind = { departments: [], positions: [] };
  const liveVsHistorical = { departments: [], positions: [] };
  const liveVsOverviewPick = { departments: [], positions: [] };
  const departmentRows = [];
  const positionRows = [];

  for (const dept of liveDepartments) {
    const mine = deptIntervals.filter((i) => i.departmentId === dept.id);
    const { primary, tags } = classifyTemporalState(
      deptIntervals,
      "departmentId",
      dept.id,
      asOfDate,
    );
    const deptBucket =
      categoryBuckets.departments[primary] ?? categoryBuckets.departments.OTHER;
    deptBucket.push(dept.id);

    const pickRow = pickedDeptById.get(dept.id) ?? null;
    const findRow = await findIntervalOnDate(prisma, "departmentStructureInterval", {
      companyId,
      entityIdField: "departmentId",
      entityId: dept.id,
      asOfDate,
    });
    const inOverview = overviewDepts.some((r) => r.departmentId === dept.id);
    const pickAmb = pickAmbiguityOnDate(
      deptIntervals,
      "departmentId",
      dept.id,
      asOfDate,
    );
    const overlapPairs = listOverlappingIntervalPairs(mine);

    if (overlapPairs.length > 0) {
      overlapReports.departments.push({
        departmentId: dept.id,
        name: dept.name,
        pairs: overlapPairs,
      });
    }

    if (
      pickRow &&
      findRow &&
      pickRow.id !== findRow.id
    ) {
      pickVsFind.departments.push({
        departmentId: dept.id,
        name: dept.name,
        pickOverviewInterval: formatIntervalBrief(pickRow),
        findIntervalOnDate: formatIntervalBrief(findRow),
      });
    }

    const liveSnap = departmentIntervalSnapshot(dept);
    if (findRow) {
      const diffs = diffSnapshotKeys(liveSnap, findRow, DEPARTMENT_INTERVAL_KEYS);
      if (diffs.length > 0) {
        liveVsHistorical.departments.push({
          departmentId: dept.id,
          name: dept.name,
          comparedTo: "findIntervalOnDate",
          asOfDate,
          diffs,
          historicalInterval: formatIntervalBrief(findRow),
        });
      }
    }
    if (pickRow) {
      const diffsPick = diffSnapshotKeys(liveSnap, pickRow, DEPARTMENT_INTERVAL_KEYS);
      if (diffsPick.length > 0) {
        liveVsOverviewPick.departments.push({
          departmentId: dept.id,
          name: dept.name,
          comparedTo: "pickRowsValidOnDate (overview)",
          asOfDate,
          diffs: diffsPick,
          historicalInterval: formatIntervalBrief(pickRow),
        });
      }
    }

    const openInterval = [...mine]
      .filter((r) => r.validTo == null)
      .sort((a, b) =>
        toDateOnly(b.validFrom).localeCompare(toDateOnly(a.validFrom)),
      )[0];

    departmentRows.push({
      نوع: "واحد",
      نام: dept.name,
      id: dept.id,
      created_at_date_UTC: toDateOnly(dept.createdAt),
      تعداد_interval: mine.length,
      وضعیت_زمانی: primary,
      برچسب‌ها: tags.join(", "),
      در_overview_ACTIVE: inOverview,
      interval_overview_pick: formatIntervalBrief(pickRow),
      interval_findOnDate: formatIntervalBrief(findRow),
      pick_equals_find: pickRow && findRow ? pickRow.id === findRow.id : pickRow === findRow,
      pick_ambiguous_same_validFrom: pickAmb.ambiguous,
      overlap_pair_count: overlapPairs.length,
      live_vs_find_mismatch: findRow
        ? !snapshotsEqual(liveSnap, findRow, DEPARTMENT_INTERVAL_KEYS)
        : null,
      created_vs_open_valid_from:
        openInterval &&
        toDateOnly(dept.createdAt) !== toDateOnly(openInterval.validFrom)
          ? `${toDateOnly(dept.createdAt)} vs ${toDateOnly(openInterval.validFrom)}`
          : null,
    });
  }

  for (const pos of livePositions) {
    const mine = posIntervals.filter((i) => i.positionId === pos.id);
    const { primary, tags } = classifyTemporalState(
      posIntervals,
      "positionId",
      pos.id,
      asOfDate,
    );
    const posBucket =
      categoryBuckets.positions[primary] ?? categoryBuckets.positions.OTHER;
    posBucket.push(pos.id);

    const pickRow = pickedPosById.get(pos.id) ?? null;
    const findRow = await findIntervalOnDate(prisma, "positionStructureInterval", {
      companyId,
      entityIdField: "positionId",
      entityId: pos.id,
      asOfDate,
    });
    const inOverview = overviewPositions.some((r) => r.positionId === pos.id);
    const pickAmb = pickAmbiguityOnDate(
      posIntervals,
      "positionId",
      pos.id,
      asOfDate,
    );
    const overlapPairs = listOverlappingIntervalPairs(mine);

    if (overlapPairs.length > 0) {
      overlapReports.positions.push({
        positionId: pos.id,
        title: pos.title,
        pairs: overlapPairs,
      });
    }

    if (pickRow && findRow && pickRow.id !== findRow.id) {
      pickVsFind.positions.push({
        positionId: pos.id,
        title: pos.title,
        pickOverviewInterval: formatIntervalBrief(pickRow),
        findIntervalOnDate: formatIntervalBrief(findRow),
      });
    }

    const liveSnap = positionIntervalSnapshot(pos);
    if (findRow) {
      const diffs = diffSnapshotKeys(liveSnap, findRow, POSITION_INTERVAL_KEYS);
      if (diffs.length > 0) {
        liveVsHistorical.positions.push({
          positionId: pos.id,
          title: pos.title,
          comparedTo: "findIntervalOnDate",
          asOfDate,
          diffs,
          historicalInterval: formatIntervalBrief(findRow),
        });
      }
    }
    if (pickRow) {
      const diffsPick = diffSnapshotKeys(liveSnap, pickRow, POSITION_INTERVAL_KEYS);
      if (diffsPick.length > 0) {
        liveVsOverviewPick.positions.push({
          positionId: pos.id,
          title: pos.title,
          comparedTo: "pickRowsValidOnDate (overview)",
          asOfDate,
          diffs: diffsPick,
          historicalInterval: formatIntervalBrief(pickRow),
        });
      }
    }

    const openInterval = [...mine]
      .filter((r) => r.validTo == null)
      .sort((a, b) =>
        toDateOnly(b.validFrom).localeCompare(toDateOnly(a.validFrom)),
      )[0];

    positionRows.push({
      نوع: "پست",
      نام: pos.title,
      id: pos.id,
      created_at_date_UTC: toDateOnly(pos.createdAt),
      تعداد_interval: mine.length,
      وضعیت_زمانی: primary,
      برچسب‌ها: tags.join(", "),
      در_overview_ACTIVE: inOverview,
      interval_overview_pick: formatIntervalBrief(pickRow),
      interval_findOnDate: formatIntervalBrief(findRow),
      pick_equals_find: pickRow && findRow ? pickRow.id === findRow.id : pickRow === findRow,
      pick_ambiguous_same_validFrom: pickAmb.ambiguous,
      overlap_pair_count: overlapPairs.length,
      live_vs_find_mismatch: findRow
        ? !snapshotsEqual(liveSnap, findRow, POSITION_INTERVAL_KEYS)
        : null,
      created_vs_open_valid_from:
        openInterval &&
        toDateOnly(pos.createdAt) !== toDateOnly(openInterval.validFrom)
          ? `${toDateOnly(pos.createdAt)} vs ${toDateOnly(openInterval.validFrom)}`
          : null,
    });
  }

  const blockingOverview = {
    departments: departmentRows
      .filter((r) => !r["در_overview_ACTIVE"])
      .map((r) => ({
        id: r.id,
        name: r.نام,
        temporal: r.وضعیت_زمانی,
        tags: r.برچسب‌ها,
      })),
    positions: positionRows
      .filter((r) => !r["در_overview_ACTIVE"])
      .map((r) => ({
        id: r.id,
        title: r.نام,
        temporal: r.وضعیت_زمانی,
        tags: r.برچسب‌ها,
      })),
  };

  const summary = {
    companyId: company.id,
    companyName: company.name,
    asOfDate,
    liveActiveDepartments: liveDepartments.length,
    liveActivePositions: livePositions.length,
    departmentIntervalRowCount: deptIntervals.length,
    positionIntervalRowCount: posIntervals.length,
    overviewActiveDepartments: overviewDepts.length,
    overviewActivePositions: overviewPositions.length,
    liveActiveDepartmentsNotInOverview: blockingOverview.departments.length,
    liveActivePositionsNotInOverview: blockingOverview.positions.length,
    departmentOverlapEntityCount: overlapReports.departments.length,
    positionOverlapEntityCount: overlapReports.positions.length,
    pickVsFindDepartmentCount: pickVsFind.departments.length,
    pickVsFindPositionCount: pickVsFind.positions.length,
    liveVsHistoricalDepartmentMismatches: liveVsHistorical.departments.length,
    liveVsHistoricalPositionMismatches: liveVsHistorical.positions.length,
    categoryCounts: {
      departments: Object.fromEntries(
        Object.entries(categoryBuckets.departments).map(([k, v]) => [k, v.length]),
      ),
      positions: Object.fromEntries(
        Object.entries(categoryBuckets.positions).map(([k, v]) => [k, v.length]),
      ),
    },
  };

  const report = {
    meta: {
      generatedAt: new Date().toISOString(),
      pickRowsIntegrityCheckPassed: pickIntegrityOk,
      logicNote:
        "overview uses listDepartment/PositionIntervalsOnDate (pickRowsValidOnDate + optional ACTIVE filter), same as buildDepartments/PositionsAsOfView; resolve uses findIntervalOnDate (validFrom desc, recordedAt desc). Overlap uses intervalsOverlap half-open policy.",
    },
    summary,
    categoryBuckets,
    overlapReports,
    pickVsFindDisagreements: pickVsFind,
    liveVsHistoricalMismatches: liveVsHistorical,
    liveVsOverviewPickMismatches: liveVsOverviewPick,
    blockingOverview,
    departments: departmentRows,
    positions: positionRows,
  };

  writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  console.log("\n=== ممیزی ساختار سازمانی (فقط‌خواندنی) ===");
  console.log(`شرکت: ${company.name} (${company.id})`);
  console.log(`تاریخ مرجع (asOfDate): ${asOfDate}`);
  console.log("\n--- خلاصه (هم‌تراز با API overview) ---");
  console.table([
    {
      metric: "واحد ACTIVE زنده",
      count: summary.liveActiveDepartments,
    },
    {
      metric: "واحد ACTIVE در overview",
      count: summary.overviewActiveDepartments,
    },
    {
      metric: "پست ACTIVE زنده",
      count: summary.liveActivePositions,
    },
    {
      metric: "پست ACTIVE در overview",
      count: summary.overviewActivePositions,
    },
    {
      metric: "زنده ولی خارج از overview (واحد)",
      count: summary.liveActiveDepartmentsNotInOverview,
    },
    {
      metric: "زنده ولی خارج از overview (پست)",
      count: summary.liveActivePositionsNotInOverview,
    },
  ]);

  console.log("\n--- تفکیک وضعیت زمانی (واحد / پست) ---");
  console.table(
    Object.entries(summary.categoryCounts.departments).map(([k, v]) => ({
      entity: "department",
      bucket: k,
      count: v,
    })),
  );
  console.table(
    Object.entries(summary.categoryCounts.positions).map(([k, v]) => ({
      entity: "position",
      bucket: k,
      count: v,
    })),
  );

  const tableSlice = (rows) =>
    rows.map((r) => ({
      نام: r.نام,
      وضعیت: r.وضعیت_زمانی,
      overview: r["در_overview_ACTIVE"] ? "بله" : "خیر",
      pick_validFrom: r.interval_overview_pick?.validFrom ?? "—",
      find_validFrom: r.interval_findOnDate?.validFrom ?? "—",
      overlap: r.overlap_pair_count,
    }));

  console.log("\n--- جدول واحدها (خلاصه) ---");
  console.table(tableSlice(departmentRows));
  console.log("\n--- جدول پست‌ها (خلاصه) ---");
  console.table(tableSlice(positionRows));

  if (liveVsHistorical.departments.length > 0 || liveVsHistorical.positions.length > 0) {
    console.log("\n--- اختلاف زنده vs findIntervalOnDate ---");
    console.log("واحد:", liveVsHistorical.departments.length);
    console.log("پست:", liveVsHistorical.positions.length);
  }

  console.log(`\nگزارش JSON: ${outputPath}`);
} finally {
  await prisma.$disconnect();
}