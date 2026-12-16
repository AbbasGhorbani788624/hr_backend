import { createError } from "../../errors/error.js";

const activeSuperAdminWhere = {
  isActive: true,
  companyRoles: {
    some: {
      companyId: null,
      role: { is: { companyId: null, code: "SUPER_ADMIN" } },
    },
  },
};

const lockActiveSuperAdminSet = async (tx) => {
  if (typeof tx.$queryRaw !== "function") {
    throw createError(
      "قفل پایگاه‌داده برای کنترل Super Admin در دسترس نیست",
      500,
      "SUPER_ADMIN_LOCK_UNAVAILABLE",
    );
  }
  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(hashtext('super_admin_active_roster'))
  `;
};

export const countActiveSuperAdmins = (tx) =>
  tx.user.count({ where: activeSuperAdminWhere });

export const assertCanDeactivateUser = async (tx, userId) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      isActive: true,
      companyRoles: {
        where: { companyId: null },
        select: {
          role: { select: { companyId: true, code: true } },
        },
      },
    },
  });

  const isSuperAdmin = user?.companyRoles.some(
    (assignment) =>
      assignment.role?.companyId === null &&
      assignment.role?.code === "SUPER_ADMIN",
  );
  if (!user?.isActive || !isSuperAdmin) return;

  await lockActiveSuperAdminSet(tx);
  if ((await countActiveSuperAdmins(tx)) <= 1) {
    throw createError(
      "امکان غیرفعال‌سازی آخرین Super Admin وجود ندارد",
      409,
      "LAST_SUPER_ADMIN",
    );
  }
};

export const assertCanRemoveSuperAdminRole = async (
  tx,
  { userId, isActive },
) => {
  if (!isActive) return;

  await lockActiveSuperAdminSet(tx);
  if ((await countActiveSuperAdmins(tx)) <= 1) {
    throw createError(
      "امکان حذف نقش آخرین Super Admin وجود ندارد",
      409,
      "LAST_SUPER_ADMIN",
    );
  }
};

export const mapLastSuperAdminConflict = async (tx, error) => {
  const databaseErrorDetails = [
    error.message,
    error.meta?.constraint,
    error.meta?.cause,
  ]
    .filter(Boolean)
    .join(" ");
  const isDatabaseGuard =
    ["P2004", "P2010"].includes(error.code) &&
    /LAST_SUPER_ADMIN|last_active_super_admin/i.test(databaseErrorDetails);
  if (error.code !== "P2034" && !isDatabaseGuard) return error;
  if (!isDatabaseGuard && (await countActiveSuperAdmins(tx)) > 1) return error;

  return createError(
    "امکان غیرفعال‌سازی یا حذف نقش آخرین Super Admin وجود ندارد",
    409,
    "LAST_SUPER_ADMIN",
  );
};

export const revokeUserSessions = (tx, userId, revokedAt = new Date()) =>
  tx.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt },
  });
