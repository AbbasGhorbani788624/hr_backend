import { createError } from "../../../errors/error.js";
import { getPagination, getPaginationMeta } from "../../../utils/pagination.js";

export const SUPER_ADMIN_AUDIT_ACTIONS = [
  "COMPANY_CREATED",
  "COMPANY_UPDATED",
  "COMPANY_DEACTIVATED",
  "COMPANY_REACTIVATED",
  "COMPANY_CREATE_FAILED",
  "COMPANY_UPDATE_FAILED",
  "COMPANY_DEACTIVATION_FAILED",
  "COMPANY_REACTIVATION_FAILED",
  "COMPANY_ADMIN_CREATED",
  "COMPANY_USER_CREATED",
  "COMPANY_USER_UPDATED",
  "COMPANY_USER_CREATE_FAILED",
  "COMPANY_USER_UPDATE_FAILED",
  "SUPER_ADMIN_USER_CREATED",
  "SUPER_ADMIN_USER_CREATE_FAILED",
  "SUPER_ADMIN_USER_UPDATED",
  "SUPER_ADMIN_USER_UPDATE_FAILED",
  "SUPER_ADMIN_USER_ACTIVATED",
  "SUPER_ADMIN_USER_DEACTIVATED",
  "SUPER_ADMIN_ROLE_GRANTED",
  "SUPER_ADMIN_ROLE_REVOKED",
  "SUPER_ADMIN_ROLE_CHANGE_FAILED",
  "SUPER_ADMIN_SESSIONS_REVOKED",
  "SUPER_ADMIN_SESSION_REVOKED",
  "SUPER_ADMIN_SESSION_REVOKE_FAILED",
  "SUPER_ADMIN_OTHER_SESSIONS_REVOKED",
  "SUPER_ADMIN_OTHER_SESSIONS_REVOKE_FAILED",
  "SUPER_ADMIN_PASSWORD_CHANGED",
  "SUPER_ADMIN_PASSWORD_CHANGE_FAILED",
  "SUPER_ADMIN_SECURITY_SETTINGS_UPDATED",
  "SUPER_ADMIN_SETTINGS_UPDATED",
];

const sensitiveFieldPattern =
  /password|token|cookie|secret|authorization|credential|api.?key|private.?key|jwt|passwordhash/i;

export const sanitizeAuditValues = (value) => {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(sanitizeAuditValues);
  if (!value || typeof value !== "object") {
    return typeof value === "string" && value.length > 4000
      ? `${value.slice(0, 4000)}...`
      : value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      sensitiveFieldPattern.test(key)
        ? "[REDACTED]"
        : sanitizeAuditValues(entry),
    ]),
  );
};

const boundedHeaderValue = (value, maxLength) =>
  typeof value === "string"
    ? value.replace(/[\r\n]/g, " ").slice(0, maxLength)
    : null;

export const buildAuditEventData = ({
  actorUserId,
  actorRole = "SUPER_ADMIN",
  action,
  entityType,
  entityId = null,
  companyId = null,
  outcome = "SUCCESS",
  errorCode = null,
  oldValues,
  newValues,
  ipAddress,
  userAgent,
}) => {
  const data = {
    companyId,
    userId: actorUserId,
    actorRole,
    action,
    entityType,
    entityId,
    outcome,
    errorCode: outcome === "FAILURE"
      ? boundedHeaderValue(errorCode ?? "OPERATION_FAILED", 100)
      : null,
    ipAddress: boundedHeaderValue(ipAddress, 64),
    userAgent: boundedHeaderValue(userAgent, 512),
  };
  if (oldValues !== undefined) {
    data.oldValues = sanitizeAuditValues(oldValues);
  }
  if (newValues !== undefined) {
    data.newValues = sanitizeAuditValues(newValues);
  }
  return data;
};

export const writeAuditEvent = (tx, event) =>
  tx.auditLog.create({ data: buildAuditEventData(event) });

export const writeFailedAuditEvent = async (
  fastify,
  event,
  operationError,
) => {
  try {
    return await writeAuditEvent(fastify.prisma, {
      ...event,
      outcome: "FAILURE",
      errorCode: operationError.code ?? "OPERATION_FAILED",
    });
  } catch (auditError) {
    fastify.log.error(
      {
        err: auditError,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId ?? null,
      },
      "Failed to persist Super Admin failure audit event",
    );
    throw createError(
      "ثبت نتیجه عملیات در گزارش Audit ناموفق بود",
      503,
      "AUDIT_LOG_FAILED",
    );
  }
};

const auditSelect = {
  id: true,
  userId: true,
  actorRole: true,
  action: true,
  entityType: true,
  entityId: true,
  outcome: true,
  errorCode: true,
  oldValues: true,
  newValues: true,
  ipAddress: true,
  userAgent: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      username: true,
      email: true,
      person: { select: { firstName: true, lastName: true } },
    },
  },
  company: { select: { id: true, name: true } },
};

const actorSearchWhere = (value) => {
  const search = typeof value === "string" ? value.trim() : "";
  if (!search) return undefined;

  const or = [
    { username: { contains: search, mode: "insensitive" } },
    { email: { contains: search, mode: "insensitive" } },
    {
      person: {
        is: {
          firstName: { contains: search, mode: "insensitive" },
        },
      },
    },
    {
      person: {
        is: {
          lastName: { contains: search, mode: "insensitive" },
        },
      },
    },
  ];

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search)) {
    or.push({ id: search });
  }

  return { user: { is: { OR: or } } };
};

const createAuditWhere = (query) => {
  const conditions = [
    { action: { in: SUPER_ADMIN_AUDIT_ACTIONS } },
  ];

  if (query.actor) {
    const actorWhere = actorSearchWhere(query.actor);
    if (actorWhere) conditions.push(actorWhere);
  }
  if (query.action) conditions.push({ action: query.action });
  if (query.entityType) conditions.push({ entityType: query.entityType });
  if (query.outcome) conditions.push({ outcome: query.outcome });

  const createdAt = {};
  if (query.fromDate) createdAt.gte = new Date(query.fromDate);
  if (query.toDate) createdAt.lte = new Date(query.toDate);
  if (Object.keys(createdAt).length > 0) {
    conditions.push({ createdAt });
  }

  return { AND: conditions };
};

const toSafeAuditRecord = (record, entity = null) => ({
  ...record,
  oldValues: sanitizeAuditValues(record.oldValues),
  newValues: sanitizeAuditValues(record.newValues),
  entity,
});

const attachEntities = async (prisma, records) => {
  const companyIds = [
    ...new Set(
      records
        .filter((record) => record.entityType === "COMPANY" && record.entityId)
        .map((record) => record.entityId),
    ),
  ];
  const userIds = [
    ...new Set(
      records
        .filter((record) => record.entityType === "USER" && record.entityId)
        .map((record) => record.entityId),
    ),
  ];

  const [companies, users] = await Promise.all([
    companyIds.length
      ? prisma.company.findMany({
          where: { id: { in: companyIds } },
          select: { id: true, name: true },
        })
      : [],
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: {
            id: true,
            username: true,
            email: true,
            person: { select: { firstName: true, lastName: true } },
          },
        })
      : [],
  ]);
  const companyById = new Map(companies.map((company) => [company.id, company]));
  const userById = new Map(users.map((user) => [user.id, user]));

  return records.map((record) => {
    const entity =
      record.entityType === "COMPANY"
        ? companyById.get(record.entityId) ?? null
        : record.entityType === "USER"
          ? userById.get(record.entityId) ?? null
          : null;
    return toSafeAuditRecord(record, entity);
  });
};

export const listSuperAdminAuditLogs = async (fastify, query = {}) => {
  if (
    query.fromDate &&
    query.toDate &&
    new Date(query.fromDate) > new Date(query.toDate)
  ) {
    throw createError(
      "بازه زمانی گزارش معتبر نیست",
      400,
      "INVALID_DATE_RANGE",
    );
  }

  const { page, limit, skip } = getPagination(query);
  const where = createAuditWhere(query);
  const [records, total] = await Promise.all([
    fastify.prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: limit,
      select: auditSelect,
    }),
    fastify.prisma.auditLog.count({ where }),
  ]);

  return {
    data: await attachEntities(fastify.prisma, records),
    pagination: getPaginationMeta(total, page, limit),
  };
};

export const getSuperAdminAuditLog = async (fastify, auditLogId) => {
  const record = await fastify.prisma.auditLog.findFirst({
    where: {
      id: auditLogId,
      action: { in: SUPER_ADMIN_AUDIT_ACTIONS },
    },
    select: auditSelect,
  });
  if (!record) {
    throw createError("رویداد Audit پیدا نشد", 404, "AUDIT_LOG_NOT_FOUND");
  }
  const [safeRecord] = await attachEntities(fastify.prisma, [record]);
  return safeRecord;
};
