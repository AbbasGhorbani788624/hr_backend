import { toDateOnly } from "./assignment-resolution.js";

const NON_RESOLVABLE_STATUSES = new Set([
  "DRAFT",
  "PENDING_APPROVAL",
  "ARCHIVED",
]);

/**
 * EntityProfile carries effectiveFrom/effectiveTo; competency junction lines and
 * goal definitions do not — they follow the resolved profile version at asOfDate.
 */
export const isEntityProfileEffectiveOnDate = (profile, asOfDate) => {
  if (!profile || NON_RESOLVABLE_STATUSES.has(profile.status)) {
    return false;
  }
  if (profile.status !== "ACTIVE" && profile.status !== "SUPERSEDED") {
    return false;
  }

  const asOf = toDateOnly(asOfDate);
  if (profile.effectiveFrom) {
    if (toDateOnly(profile.effectiveFrom) > asOf) {
      return false;
    }
  }
  if (profile.effectiveTo) {
    if (toDateOnly(profile.effectiveTo) < asOf) {
      return false;
    }
  }
  return true;
};

const compareProfilesForAsOfDate = (a, b) => {
  const aActivated = a.activatedAt ? toDateOnly(a.activatedAt) : null;
  const bActivated = b.activatedAt ? toDateOnly(b.activatedAt) : null;
  if (aActivated !== bActivated) {
    if (aActivated == null) {
      return 1;
    }
    if (bActivated == null) {
      return -1;
    }
    if (aActivated !== bActivated) {
      return bActivated.localeCompare(aActivated);
    }
  }
  const versionDelta = (b.version ?? 0) - (a.version ?? 0);
  if (versionDelta !== 0) {
    return versionDelta;
  }
  return String(b.id).localeCompare(String(a.id));
};

/**
 * Picks the organizational profile version that was in effect on asOfDate.
 * Uses effectiveFrom/To when set, otherwise activatedAt ordering among
 * ACTIVE and SUPERSEDED rows (same lifecycle rules as apply/supersede).
 */
export const selectEntityProfileForAsOfDate = (profiles, asOfDate) => {
  if (!profiles?.length) {
    return null;
  }

  const asOf = toDateOnly(asOfDate);
  const inWindow = profiles.filter((profile) =>
    isEntityProfileEffectiveOnDate(profile, asOfDate),
  );
  if (inWindow.length === 0) {
    return null;
  }

  const activatedByDate = inWindow.filter((profile) => {
    if (!profile.activatedAt) {
      return profile.status === "ACTIVE";
    }
    return toDateOnly(profile.activatedAt) <= asOf;
  });

  const pool = activatedByDate.length > 0 ? activatedByDate : inWindow;
  const chosen = [...pool].sort(compareProfilesForAsOfDate)[0];
  return chosen ?? null;
};