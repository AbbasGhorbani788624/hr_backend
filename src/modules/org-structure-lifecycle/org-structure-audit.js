import { writeAuditLog } from "../audit-log/audit-log.writer.js";

export const auditOrgStructureLifecycle = async (
  tx,
  {
    companyId,
    userId,
    action,
    entityType,
    entityId,
    oldValues = null,
    newValues = null,
    ipAddress = null,
  },
) =>
  writeAuditLog(tx, {
    companyId,
    userId,
    action,
    entityType,
    entityId,
    oldValues,
    newValues,
    ipAddress,
  });