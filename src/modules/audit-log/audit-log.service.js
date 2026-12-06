import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { describeAuditEvent } from "./audit-log.descriptions.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

const mapRow = (row) => ({
  id: row.id,
  companyId: row.companyId,
  action: row.action,
  entityType: row.entityType,
  entityId: row.entityId,
  description: describeAuditEvent(row.action),
  oldValues: row.oldValues,
  newValues: row.newValues,
  recordedAt: row.createdAt,
  actor: row.user
    ? {
        id: row.user.id,
        username: row.user.username,
        firstName: row.user.person?.firstName ?? null,
        lastName: row.user.person?.lastName ?? null,
      }
    : null,
});

export const listOrganizationAuditLogs = async (
  prisma,
  {
    userId,
    companyId,
    entityType,
    entityId,
    actorUserId,
    action,
    fromDate,
    toDate,
    limit = 50,
    cursor,
  },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.ORGANIZATION_AUDIT_READ,
  );

  const take = Math.min(Math.max(limit, 1), 200);
  const where = { companyId };

  if (entityType) {
    where.entityType = entityType;
  }
  if (entityId) {
    where.entityId = entityId;
  }
  if (actorUserId) {
    where.userId = actorUserId;
  }
  if (action) {
    where.action = action;
  }
  if (fromDate || toDate) {
    where.createdAt = {};
    if (fromDate) {
      const from = toDateOnly(fromDate);
      where.createdAt.gte = new Date(`${from}T00:00:00.000Z`);
    }
    if (toDate) {
      where.createdAt.lte = new Date(`${toDateOnly(toDate)}T23:59:59.999Z`);
    }
  }
  if (cursor) {
    where.id = { lt: cursor };
  }

  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    select: {
      id: true,
      companyId: true,
      action: true,
      entityType: true,
      entityId: true,
      oldValues: true,
      newValues: true,
      createdAt: true,
      user: {
        select: {
          id: true,
          username: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });

  const hasMore = rows.length > take;
  const items = (hasMore ? rows.slice(0, take) : rows).map(mapRow);

  return {
    items,
    nextCursor: hasMore ? items.at(-1)?.id ?? null : null,
  };
};

export const assertAuditLogImmutable = () => {
  throw createError(
    "سوابق audit فقط خواندنی هستند",
    405,
    "AUDIT_LOG_IMMUTABLE",
  );
};