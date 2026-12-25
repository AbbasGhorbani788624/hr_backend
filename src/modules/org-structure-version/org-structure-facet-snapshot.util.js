import { createError } from "../../errors/error.js";
import { valuesEqual } from "./org-structure-version-compare.util.js";

export const responsibilityKey = (row) =>
  `${row.title}\0${row.importance ?? "MEDIUM"}`;
export const authorityKey = (row) => `${row.title}\0${row.authorityType}`;
export const conditionKey = (row) => `${row.conditionType}\0${row.title}`;

export const FACET_KIND_CONFIG = {
  responsibility: {
    idField: "responsibilityId",
    keyFn: responsibilityKey,
    label: "مسئولیت",
    compareFields: [
      ["title", "عنوان"],
      ["description", "توضیحات"],
      ["importance", "اهمیت"],
      ["expectedResult", "نتیجه مورد انتظار"],
      ["measurementMethod", "روش سنجش"],
      ["weight", "وزن"],
    ],
    hasLiveStatus: true,
  },
  authority: {
    idField: "authorityId",
    keyFn: authorityKey,
    label: "اختیار",
    compareFields: [
      ["title", "عنوان"],
      ["description", "توضیحات"],
      ["authorityType", "نوع اختیار"],
      ["limitValue", "محدودیت"],
    ],
    hasLiveStatus: true,
  },
  condition: {
    idField: "conditionId",
    keyFn: conditionKey,
    label: "شرط احراز",
    compareFields: [
      ["conditionType", "نوع شرط"],
      ["title", "عنوان"],
      ["description", "توضیحات"],
      ["minimumValue", "حداقل"],
      ["isMandatory", "اجباری"],
      ["priority", "اولویت"],
    ],
    hasLiveStatus: false,
  },
};

export const getSnapshotFacetId = (row, idField) => {
  const value = row?.[idField];
  if (value == null || value === "") {
    return null;
  }
  return String(value);
};

export const snapshotFacetsHaveStableIds = (rows, idField) =>
  (rows ?? []).every((row) => Boolean(getSnapshotFacetId(row, idField)));

export const assertNoDuplicateSnapshotIds = (desired, { idField, facetLabel, positionTitle }) => {
  const seen = new Set();
  for (const row of desired ?? []) {
    const snapId = getSnapshotFacetId(row, idField);
    if (!snapId) {
      continue;
    }
    if (seen.has(snapId)) {
      throw createError(
        `شناسه تکراری ${facetLabel} در Snapshot پست «${positionTitle}»`,
        409,
        "ORG_STRUCTURE_SNAPSHOT_DUPLICATE_FACET_ID",
        { idField, facetId: snapId, positionTitle },
      );
    }
    seen.add(snapId);
  }
};

export const resolveLegacyFacetMatch = (
  desired,
  liveRows,
  { keyFn, facetLabel, positionTitle, throwOnAmbiguous = true },
) => {
  const key = keyFn(desired);
  const matches = liveRows.filter((row) => keyFn(row) === key);
  if (matches.length === 0) {
    return null;
  }
  if (matches.length === 1) {
    return matches[0];
  }
  if (!throwOnAmbiguous) {
    return { ambiguous: true, matchCount: matches.length };
  }
  throw createError(
    `تطبیق مبهم ${facetLabel} در پست «${positionTitle}» — چند ردیف عملیاتی با کلید یکسان`,
    409,
    "ORG_STRUCTURE_FACET_LEGACY_MATCH_AMBIGUOUS",
    {
      positionTitle,
      facetLabel,
      matchIds: matches.map((row) => row.id),
    },
  );
};

/**
 * @returns {import('@prisma/client').PositionResponsibility | null | { ambiguous: true }}
 */
export const resolveSnapshotFacetMatch = (
  desired,
  liveRows,
  {
    idField,
    keyFn,
    facetLabel,
    positionId,
    positionTitle,
    throwOnAmbiguous = true,
  },
) => {
  const snapId = getSnapshotFacetId(desired, idField);
  if (snapId) {
    const match = liveRows.find((row) => row.id === snapId);
    if (match) {
      if (match.positionId !== positionId) {
        throw createError(
          `${facetLabel} با شناسه ${snapId} به پست دیگری تعلق دارد`,
          409,
          "ORG_STRUCTURE_FACET_ID_WRONG_POSITION",
          { facetId: snapId, positionTitle, expectedPositionId: positionId },
        );
      }
      return match;
    }
    return null;
  }
  return resolveLegacyFacetMatch(desired, liveRows, {
    keyFn,
    facetLabel,
    positionTitle,
    throwOnAmbiguous,
  });
};

export const collectSnapshotFacetPreflightIssues = (
  content,
  liveFacetsByPosition,
  { critical, warnings, push },
) => {
  for (const pos of content.positions ?? []) {
    const positionId = pos.entityId;
    const live = liveFacetsByPosition.get(positionId) ?? {
      responsibilities: [],
      authorities: [],
      conditions: [],
    };

    for (const [kind, config] of Object.entries(FACET_KIND_CONFIG)) {
      const desired = pos[kind === "responsibility" ? "responsibilities" : kind === "authority" ? "authorities" : "conditions"] ?? [];
      const idField = config.idField;
      const liveKey =
        kind === "responsibility"
          ? "responsibilities"
          : kind === "authority"
            ? "authorities"
            : "conditions";
      const liveRows = live[liveKey] ?? [];

      try {
        assertNoDuplicateSnapshotIds(desired, {
          idField,
          facetLabel: config.label,
          positionTitle: pos.title,
        });
      } catch (err) {
        push(critical, {
          kind: "SNAPSHOT_DUPLICATE_FACET_ID",
          severity: "critical",
          positionTitle: pos.title,
          message: err.message,
        });
        continue;
      }

      const hasIds = snapshotFacetsHaveStableIds(desired, idField);
      if (!hasIds && desired.length > 0) {
        push(warnings, {
          kind: "SNAPSHOT_FACET_LEGACY_WITHOUT_IDS",
          severity: "warning",
          positionTitle: pos.title,
          message: `Snapshot پست «${pos.title}» فاقد شناسه پایدار ${config.label} است؛ تطبیق با کلید ترکیبی انجام می‌شود.`,
        });
      }

      for (const row of desired) {
        const snapId = getSnapshotFacetId(row, idField);
        if (snapId) {
          for (const [otherPositionId, bundle] of liveFacetsByPosition) {
            if (otherPositionId === positionId) {
              continue;
            }
            const foreign = (bundle[liveKey] ?? []).find((liveRow) => liveRow.id === snapId);
            if (foreign) {
              push(critical, {
                kind: "SNAPSHOT_FACET_ID_FOREIGN_POSITION",
                severity: "critical",
                positionTitle: pos.title,
                message: `${config.label} با شناسه ${snapId} در پست دیگری در ساختار زنده وجود دارد.`,
              });
            }
          }
        }

        const match = resolveSnapshotFacetMatch(row, liveRows, {
          idField,
          keyFn: config.keyFn,
          facetLabel: config.label,
          positionId,
          positionTitle: pos.title,
          throwOnAmbiguous: false,
        });
        if (match?.ambiguous) {
          push(critical, {
            kind: "FACET_LEGACY_MATCH_AMBIGUOUS",
            severity: "critical",
            positionTitle: pos.title,
            message: `تطبیق مبهم ${config.label} «${row.title ?? ""}» در پست «${pos.title}» — انتشار/فعال‌سازی متوقف می‌شود.`,
          });
        }
      }
    }
  }
};

export const loadLiveFacetsByPositionId = async (prisma, positionIds) => {
  const map = new Map();
  if (positionIds.length === 0) {
    return map;
  }
  const [responsibilities, authorities, conditions] = await Promise.all([
    prisma.positionResponsibility.findMany({
      where: { positionId: { in: positionIds } },
    }),
    prisma.positionAuthority.findMany({
      where: { positionId: { in: positionIds } },
    }),
    prisma.positionCondition.findMany({
      where: { positionId: { in: positionIds } },
    }),
  ]);
  const append = (rows, field) => {
    for (const row of rows) {
      const bundle = map.get(row.positionId) ?? {
        responsibilities: [],
        authorities: [],
        conditions: [],
      };
      bundle[field].push(row);
      map.set(row.positionId, bundle);
    }
  };
  append(responsibilities, "responsibilities");
  append(authorities, "authorities");
  append(conditions, "conditions");
  for (const id of positionIds) {
    if (!map.has(id)) {
      map.set(id, { responsibilities: [], authorities: [], conditions: [] });
    }
  }
  return map;
};

const facetIndexKey = (row, idField, keyFn) =>
  getSnapshotFacetId(row, idField) ?? `key:${keyFn(row)}`;

export const comparePositionFacetLists = (leftList, rightList, config) => {
  const { idField, keyFn, label: facetLabel, compareFields } = config;
  const left = new Map(
    (leftList ?? []).map((row) => [facetIndexKey(row, idField, keyFn), row]),
  );
  const right = new Map(
    (rightList ?? []).map((row) => [facetIndexKey(row, idField, keyFn), row]),
  );

  const added = [];
  const removed = [];
  const fieldChanges = [];

  for (const [key, row] of right) {
    if (!left.has(key)) {
      added.push({
        facetId: getSnapshotFacetId(row, idField),
        title: row.title ?? row.conditionType,
        facetLabel,
      });
    }
  }
  for (const [key, row] of left) {
    if (!right.has(key)) {
      removed.push({
        facetId: getSnapshotFacetId(row, idField),
        title: row.title ?? row.conditionType,
        facetLabel,
      });
    }
  }
  for (const [key, leftRow] of left) {
    const rightRow = right.get(key);
    if (!rightRow) {
      continue;
    }
    for (const [field, fieldLabel] of compareFields) {
      const a = leftRow[field] ?? null;
      const b = rightRow[field] ?? null;
      const numeric = field === "weight" || field === "limitValue";
      if (valuesEqual(a, b, { numeric })) {
        continue;
      }
      fieldChanges.push({
        facetId: getSnapshotFacetId(rightRow, idField) ?? getSnapshotFacetId(leftRow, idField),
        facetLabel,
        title: rightRow.title ?? rightRow.conditionType,
        field,
        fieldLabel,
        before: a,
        after: b,
      });
    }
  }

  return { added, removed, fieldChanges };
};

export const compareAllPositionFacets = (leftPositions, rightPositions) => {
  const leftById = new Map(leftPositions.map((row) => [row.entityId, row]));
  const rightById = new Map(rightPositions.map((row) => [row.entityId, row]));
  const positionIds = new Set([...leftById.keys(), ...rightById.keys()]);

  const byPosition = [];
  const totals = {
    responsibilities: { added: 0, removed: 0, fieldChanges: 0 },
    authorities: { added: 0, removed: 0, fieldChanges: 0 },
    conditions: { added: 0, removed: 0, fieldChanges: 0 },
  };

  for (const positionId of positionIds) {
    const leftPos = leftById.get(positionId);
    const rightPos = rightById.get(positionId);
    const label =
      rightPos?.title ?? leftPos?.title ?? positionId;
    const facetDiffs = {};

    for (const [kind, config] of Object.entries(FACET_KIND_CONFIG)) {
      const listKey =
        kind === "responsibility"
          ? "responsibilities"
          : kind === "authority"
            ? "authorities"
            : "conditions";
      const diff = comparePositionFacetLists(
        leftPos?.[listKey],
        rightPos?.[listKey],
        config,
      );
      facetDiffs[kind] = diff;
      totals[listKey].added += diff.added.length;
      totals[listKey].removed += diff.removed.length;
      totals[listKey].fieldChanges += diff.fieldChanges.length;
    }

    const hasChange = Object.values(facetDiffs).some(
      (d) => d.added.length || d.removed.length || d.fieldChanges.length,
    );
    if (hasChange) {
      byPosition.push({
        positionEntityId: positionId,
        positionLabel: label,
        ...facetDiffs,
      });
    }
  }

  return { byPosition, totals };
};