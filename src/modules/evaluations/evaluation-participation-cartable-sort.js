/** زمان مرتب‌سازی کارتابل: جدیدترین فعالیت بالاتر. */
export const participationAssignmentRecencyMs = (row) => {
  const updated = row?.updatedAt;
  const created = row?.createdAt;
  const updatedMs =
    updated instanceof Date
      ? updated.getTime()
      : updated
        ? Date.parse(String(updated))
        : 0;
  const createdMs =
    created instanceof Date
      ? created.getTime()
      : created
        ? Date.parse(String(created))
        : 0;
  return updatedMs || createdMs || 0;
};

export const sortParticipationAssignmentRowsNewestFirst = (rows) =>
  [...rows].sort((a, b) => {
    const byRecency =
      participationAssignmentRecencyMs(b) - participationAssignmentRecencyMs(a);
    if (byRecency !== 0) {
      return byRecency;
    }
    return String(b.id).localeCompare(String(a.id));
  });

export const sortParticipationAssignmentsNewestFirst = (assignments) =>
  [...assignments].sort((a, b) => {
    const byRecency =
      participationAssignmentRecencyMs(b) - participationAssignmentRecencyMs(a);
    if (byRecency !== 0) {
      return byRecency;
    }
    return String(b.id).localeCompare(String(a.id));
  });