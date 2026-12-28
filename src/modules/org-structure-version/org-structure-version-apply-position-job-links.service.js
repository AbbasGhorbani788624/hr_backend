import { randomUUID } from "node:crypto";
import { parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  assertValidIntervalBounds,
  isIntervalValidOnDate,
} from "../shared/date-interval.js";
import { addCalendarDays, parseRelationDate } from "../positions/position-relation-interval.js";
import { snapshotPositionJobLinkIntervalKey } from "./org-structure-version-snapshot-position-job-links.validation.js";

/**
 * هم‌راستاسازی position_job_requirements با Snapshot نسخه.
 *
 * سیاست:
 * - هر ردیف Snapshot با کلید (positionId, jobId, validFrom[, validTo]) upsert می‌شود.
 * - فقط جفت‌های (position, job) که در Snapshot پیوند دارند مدیریت می‌شوند.
 * - بازهٔ Live همان جفت که در Snapshot نیست ولی در تاریخ اعمال فعال است → validTo = روز قبل از اعمال.
 * - شناسهٔ Live پایدار: تطبیق بر اساس positionId + jobId + validFrom؛ id جدید فقط برای ردیف جدید.
 */
export const applySnapshotPositionJobLinksToLive = async (
  tx,
  companyId,
  content,
  effectiveFrom,
) => {
  const eff = toDateOnly(effectiveFrom);
  const prevEndIso = addCalendarDays(eff, -1);
  const links = content.positionJobLinks ?? [];

  const snapshotKeys = new Set();
  const pairsInSnapshot = new Set();

  let upserted = 0;
  let closed = 0;

  for (const row of links) {
    pairsInSnapshot.add(`${row.positionEntityId}\0${row.jobEntityId}`);
    snapshotKeys.add(snapshotPositionJobLinkIntervalKey(row));
  }

  const liveRows = await tx.positionJobRequirement.findMany({
    where: { companyId },
  });

  for (const row of links) {
    const validFrom = parseDate(row.validFrom);
    const validTo = row.validTo ? parseDate(row.validTo) : null;
    assertValidIntervalBounds({ validFrom, validTo });

    const existing = liveRows.find(
      (live) =>
        live.positionId === row.positionEntityId &&
        live.jobId === row.jobEntityId &&
        toDateOnly(live.validFrom) === toDateOnly(validFrom),
    );

    if (existing) {
      const nextTo = validTo;
      const currentTo = existing.validTo ? toDateOnly(existing.validTo) : null;
      const nextToIso = nextTo ? toDateOnly(nextTo) : null;
      if (currentTo !== nextToIso) {
        await tx.positionJobRequirement.update({
          where: { id: existing.id },
          data: { validTo: nextTo },
        });
        upserted += 1;
      }
      continue;
    }

    await tx.positionJobRequirement.create({
      data: {
        id: randomUUID(),
        companyId,
        positionId: row.positionEntityId,
        jobId: row.jobEntityId,
        validFrom,
        validTo,
        isPrimary: false,
      },
    });
    upserted += 1;
  }

  for (const live of liveRows) {
    const pairKey = `${live.positionId}\0${live.jobId}`;
    if (!pairsInSnapshot.has(pairKey)) {
      continue;
    }

    const liveKey = [
      live.positionId,
      live.jobId,
      toDateOnly(live.validFrom),
      live.validTo ? toDateOnly(live.validTo) : "",
    ].join("\0");

    if (snapshotKeys.has(liveKey)) {
      continue;
    }

    if (!isIntervalValidOnDate(live, eff)) {
      continue;
    }

    const endDate = parseRelationDate(prevEndIso);
    assertValidIntervalBounds({ validFrom: live.validFrom, validTo: endDate });
    await tx.positionJobRequirement.update({
      where: { id: live.id },
      data: { validTo: endDate },
    });
    closed += 1;
  }

  return {
    upserted,
    closed,
    snapshotLinkCount: links.length,
    managedPairCount: pairsInSnapshot.size,
  };
};