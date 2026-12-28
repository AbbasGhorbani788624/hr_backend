import { listManagerialRelations } from "../positions/position-relation.service.js";

/**
 * محدودهٔ مالکیت نسخهٔ ساختار سازمانی روی روابط پست:
 *
 * - MANAGERIAL + isPrimary: خط مدیریتی رسمی چارت (همان منبع subordinates / as-of ساختار).
 * - REPORTING: خطوط گزارش‌دهی (مثلاً در ارزیابی) — خارج از نسخهٔ ساختار.
 * - SUPERVISORY: سرپرستی موازی — خارج از نسخهٔ ساختار.
 * - MANAGERIAL غیر primary: تاریخچه / لبه‌های غیرعملیاتی — capture نمی‌شود.
 */
export const isOrgStructureSnapshotOwnedPositionRelation = (relation) =>
  relation?.relationType === "MANAGERIAL" && relation?.isPrimary === true;

/**
 * روابط قابل capture برای Snapshot رسمی ساختار (فعال در تاریخ as-of).
 */
export const listOrgStructureSnapshotPositionRelations = (prisma, companyId, options) =>
  listManagerialRelations(prisma, companyId, options);

export const mapLivePositionRelationToSnapshotRow = (row) => ({
  entityId: row.id,
  parentPositionEntityId: row.parentPositionId,
  childPositionEntityId: row.childPositionId,
  parentPositionTitle:
    row.parentPosition?.title ?? row.parentPositionTitle ?? "",
  childPositionTitle: row.childPosition?.title ?? row.childPositionTitle ?? "",
  relationType: row.relationType,
  isPrimary: row.isPrimary,
  startDate: row.startDate,
  endDate: row.endDate,
  status: row.status,
});