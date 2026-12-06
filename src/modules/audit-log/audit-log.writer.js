/**
 * Shared AuditLog writer — append-only from application services.
 */
export const writeAuditLog = async (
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
  tx.auditLog.create({
    data: {
      companyId,
      userId,
      action,
      entityType,
      entityId,
      oldValues,
      newValues,
      ipAddress,
    },
  });