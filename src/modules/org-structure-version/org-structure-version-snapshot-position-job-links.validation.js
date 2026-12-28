import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  assertValidIntervalBounds,
  intervalsOverlap,
  isIntervalValidOnDate,
} from "../shared/date-interval.js";

export const snapshotPositionJobLinkIntervalKey = (row) =>
  [
    row.positionEntityId,
    row.jobEntityId,
    toDateOnly(parseDate(row.validFrom)),
    row.validTo ? toDateOnly(parseDate(row.validTo)) : "",
  ].join("\0");

export const collectSnapshotPositionJobLinkCriticalIssues = (
  content,
  { asOfDate, positionByEntityId, jobByEntityId },
) => {
  const critical = [];
  const links = content.positionJobLinks ?? [];

  for (const row of links) {
    const positionTitle =
      positionByEntityId.get(row.positionEntityId)?.title ?? row.positionTitle;
    const jobTitle = jobByEntityId.get(row.jobEntityId)?.title ?? row.jobTitle;

    if (!positionByEntityId.has(row.positionEntityId)) {
      critical.push({
        kind: "SNAPSHOT_BROKEN_POSITION_JOB_LINK_POSITION",
        severity: "critical",
        positionTitle,
        jobTitle,
        message: `پیوند پست–شغل به پست ناموجود در Snapshot اشاره می‌کند (پست: ${positionTitle ?? row.positionEntityId}).`,
      });
    }
    if (!jobByEntityId.has(row.jobEntityId)) {
      critical.push({
        kind: "SNAPSHOT_BROKEN_POSITION_JOB_LINK_JOB",
        severity: "critical",
        positionTitle,
        jobTitle,
        message: `پیوند پست–شغل به شغل ناموجود در Snapshot اشاره می‌کند (شغل: ${jobTitle ?? row.jobEntityId}).`,
      });
    }

    try {
      const validFrom = parseDate(row.validFrom);
      const validTo = row.validTo ? parseDate(row.validTo) : null;
      assertValidIntervalBounds({ validFrom, validTo });
    } catch (error) {
      critical.push({
        kind: "SNAPSHOT_POSITION_JOB_LINK_INVALID_INTERVAL",
        severity: "critical",
        positionTitle,
        jobTitle,
        message:
          error instanceof Error && error.message
            ? `پیوند پست–شغل «${positionTitle}» ↔ «${jobTitle}»: ${error.message}`
            : `بازهٔ پیوند پست–شغل نامعتبر است.`,
      });
    }
  }

  const byPair = new Map();
  for (const row of links) {
    const pairKey = `${row.positionEntityId}\0${row.jobEntityId}`;
    const bucket = byPair.get(pairKey) ?? [];
    bucket.push(row);
    byPair.set(pairKey, bucket);
  }

  for (const [, pairRows] of byPair) {
    for (let i = 0; i < pairRows.length; i += 1) {
      for (let j = i + 1; j < pairRows.length; j += 1) {
        const left = {
          validFrom: parseDate(pairRows[i].validFrom),
          validTo: pairRows[i].validTo ? parseDate(pairRows[i].validTo) : null,
        };
        const right = {
          validFrom: parseDate(pairRows[j].validFrom),
          validTo: pairRows[j].validTo ? parseDate(pairRows[j].validTo) : null,
        };
        if (intervalsOverlap(left, right)) {
          const posTitle =
            positionByEntityId.get(pairRows[i].positionEntityId)?.title ??
            pairRows[i].positionTitle;
          const jobTitle =
            jobByEntityId.get(pairRows[i].jobEntityId)?.title ?? pairRows[i].jobTitle;
          critical.push({
            kind: "SNAPSHOT_POSITION_JOB_LINK_OVERLAP",
            severity: "critical",
            positionTitle: posTitle,
            jobTitle,
            message: `پیوندهای پست–شغل «${posTitle}» ↔ «${jobTitle}» در Snapshot روی هم می‌افتند.`,
          });
          break;
        }
      }
    }
  }

  const activeOnAsOf = links.filter((row) =>
    isIntervalValidOnDate(
      {
        validFrom: parseDate(row.validFrom),
        validTo: row.validTo ? parseDate(row.validTo) : null,
      },
      asOfDate,
    ),
  );
  const activePairKeys = new Set(
    activeOnAsOf.map((row) => `${row.positionEntityId}\0${row.jobEntityId}`),
  );
  for (const pairKey of activePairKeys) {
    const activeForPair = activeOnAsOf.filter(
      (row) => `${row.positionEntityId}\0${row.jobEntityId}` === pairKey,
    );
    if (activeForPair.length > 1) {
      const sample = activeForPair[0];
      critical.push({
        kind: "SNAPSHOT_POSITION_JOB_LINK_MULTIPLE_ACTIVE",
        severity: "critical",
        positionTitle: sample.positionTitle,
        jobTitle: sample.jobTitle,
        message: `بیش از یک پیوند پست–شغل فعال در تاریخ مؤثر برای همان جفت وجود دارد.`,
      });
    }
  }

  return critical;
};

export const assertSnapshotPositionJobLinksApplyable = (issues) => {
  if (issues.length === 0) {
    return;
  }
  throw createError(
    "پیوندهای پست–شغل Snapshot برای عملیاتی‌سازی قابل اعمال نیستند",
    409,
    "SNAPSHOT_POSITION_JOB_LINKS_NOT_APPLYABLE",
    { critical: issues },
  );
};