import { createError } from "../../errors/error.js";
import {
  detectOperationalManagerialCycle,
  isRelationActiveOnDate,
} from "../positions/position-relation-interval.js";
import { detectSnapshotOperationalPrimaryManagerConflicts } from "./org-structure-version-publish-preflight.service.js";
import { isOrgStructureSnapshotOwnedPositionRelation } from "./org-structure-position-relation-snapshot.util.js";
import { assertDraftPositionRelationsPayload } from "./org-structure-version-draft.util.js";

const relationGraphError = (message, code, details = null) => {
  const err = createError(message, 409, code, details);
  return err;
};

/**
 * ورودی API را به MANAGERIAL + primary استاندارد می‌کند؛ REPORTING/SUPERVISORY و primary=false رد می‌شود.
 */
export const normalizeIncomingDraftPositionRelations = (relations) => {
  const input = relations ?? [];
  const normalized = [];

  for (const rel of input) {
    if (rel.relationType != null && rel.relationType !== "MANAGERIAL") {
      throw createError(
        "در Snapshot نسخه فقط روابط مدیریتی اصلی (MANAGERIAL + isPrimary) مجاز است؛ روابط گزارش‌دهی پشتیبانی نمی‌شوند.",
        400,
        "DRAFT_POSITION_RELATION_NOT_ALLOWED",
        { relationType: rel.relationType, isPrimary: rel.isPrimary },
      );
    }
    if (rel.isPrimary === false) {
      throw createError(
        "در Snapshot نسخه فقط روابط مدیریتی اصلی (MANAGERIAL + isPrimary) مجاز است؛ روابط گزارش‌دهی پشتیبانی نمی‌شوند.",
        400,
        "DRAFT_POSITION_RELATION_NOT_ALLOWED",
        { relationType: rel.relationType ?? "MANAGERIAL", isPrimary: false },
      );
    }
    normalized.push({
      ...rel,
      relationType: "MANAGERIAL",
      isPrimary: true,
    });
  }

  assertDraftPositionRelationsPayload(normalized);
  return normalized;
};

/**
 * اعتبارسنج گراف روابط ذخیره‌شونده در Snapshot (پس از resolve پست‌ها، قبل از deleteMany).
 */
export const validateDraftPositionRelationRows = (rows, { asOfDate }) => {
  for (const row of rows) {
    if (!isOrgStructureSnapshotOwnedPositionRelation(row)) {
      throw createError(
        "در Snapshot نسخه فقط روابط مدیریتی اصلی (MANAGERIAL + isPrimary) مجاز است",
        400,
        "DRAFT_POSITION_RELATION_NOT_ALLOWED",
      );
    }
    if (row.parentPositionEntityId === row.childPositionEntityId) {
      throw relationGraphError(
        "پست نمی‌تواند مدیر مستقیم خودش باشد",
        "DRAFT_POSITION_RELATION_SELF_REFERENCE",
        { positionEntityId: row.childPositionEntityId },
      );
    }
  }

  const activeEdgeKeys = new Set();
  for (const row of rows) {
    if (
      !isRelationActiveOnDate(
        {
          status: row.status,
          startDate: row.startDate,
          endDate: row.endDate,
        },
        asOfDate,
      )
    ) {
      continue;
    }
    const edgeKey = `${row.childPositionEntityId}\0${row.parentPositionEntityId}`;
    if (activeEdgeKeys.has(edgeKey)) {
      throw relationGraphError(
        "برای یک پست فرزند، رابطه مدیریتی primary تکراری با همان بالادست مجاز نیست",
        "DRAFT_POSITION_RELATION_DUPLICATE_EDGE",
        {
          childPositionEntityId: row.childPositionEntityId,
          parentPositionEntityId: row.parentPositionEntityId,
        },
      );
    }
    activeEdgeKeys.add(edgeKey);
  }

  const primaryConflicts = detectSnapshotOperationalPrimaryManagerConflicts(
    rows,
    asOfDate,
  );
  if (primaryConflicts.length > 0) {
    throw relationGraphError(
      "هر پست فقط یک بالادست مدیریتی primary فعال می‌تواند داشته باشد",
      "DRAFT_POSITION_MANAGERIAL_PRIMARY_CONFLICT",
      { conflicts: primaryConflicts },
    );
  }

  if (detectOperationalManagerialCycle(rows, asOfDate)) {
    throw relationGraphError(
      "سلسله‌مراتب مدیریتی پست‌ها در نسخه دارای چرخه است",
      "DRAFT_POSITION_MANAGERIAL_CYCLE",
    );
  }
};