import { randomBytes } from "node:crypto";
import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { hashToken } from "../../utils/auth.js";
import {
  assertGrantIsActive,
  assertGrantMatchesAssignment,
} from "./evaluation-external-access.helpers.js";
import { loadAssignmentForParticipation } from "./evaluation-participation.authorization.js";

const generateRawToken = () => randomBytes(32).toString("base64url");

const resolveFinalPhaseExpiry = (assignment) => {
  const finalPhase = assignment.phases?.find((p) => p.phase === "FINAL");
  if (finalPhase?.closesAt) {
    return new Date(finalPhase.closesAt);
  }
  if (assignment.cycle?.finalEndsAt) {
    return new Date(assignment.cycle.finalEndsAt);
  }
  const fallback = new Date();
  fallback.setDate(fallback.getDate() + 30);
  return fallback;
};

const assertAssignmentEligibleForExternalGrant = (assignment) => {
  if (assignment.status !== "ACTIVE") {
    throw createError("تخصیص فعال نیست", 409, "ASSIGNMENT_NOT_ACTIVE");
  }
  if (!assignment.evaluatorExternalContactId) {
    throw createError(
      "این تخصیص ارزیاب خارجی ندارد",
      422,
      "EXTERNAL_EVALUATOR_REQUIRED",
    );
  }
  if (assignment.evaluatorEmployeeId) {
    throw createError(
      "تخصیص ارزیاب داخلی دارد؛ دسترسی خارجی مجاز نیست",
      422,
      "INTERNAL_EVALUATOR_PRESENT",
    );
  }
};

export const issueExternalAccessGrant = async (
  prisma,
  { companyId, assignmentId, userId, expiresAt = null, revokeExisting = true },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentEligibleForExternalGrant(assignment);

  const contact = await prisma.evaluationExternalContact.findFirst({
    where: {
      id: assignment.evaluatorExternalContactId,
      companyId,
      isActive: true,
    },
  });
  if (!contact) {
    throw createError("مخاطب خارجی یافت نشد", 404, "EXTERNAL_CONTACT_NOT_FOUND");
  }

  const expiry = expiresAt ? new Date(expiresAt) : resolveFinalPhaseExpiry(assignment);
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);

  const grant = await prisma.$transaction(async (tx) => {
    if (revokeExisting) {
      await tx.evaluationExternalAccessGrant.updateMany({
        where: {
          companyId,
          assignmentId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }

    const created = await tx.evaluationExternalAccessGrant.create({
      data: {
        companyId,
        assignmentId,
        externalContactId: contact.id,
        tokenHash,
        expiresAt: expiry,
        createdById: userId,
      },
    });

    if (userId) {
      await writeAuditLog(tx, {
        companyId,
        userId,
        action: "EVALUATION_EXTERNAL_ACCESS_GRANTED",
        entityType: "EVALUATION_ASSIGNMENT",
        entityId: assignmentId,
        newValues: {
          grantId: created.id,
          externalContactId: contact.id,
          expiresAt: expiry.toISOString(),
        },
      });
    }

    return created;
  });

  return {
    grantId: grant.id,
    token: rawToken,
    expiresAt: grant.expiresAt,
    assignmentId,
    externalContactId: contact.id,
  };
};

export const ensureExternalAccessGrantForFinalPhase = async (
  prisma,
  { companyId, assignmentId, userId = null },
) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: { phases: true, cycle: true },
  });
  if (!assignment?.evaluatorExternalContactId || assignment.evaluatorEmployeeId) {
    return { skipped: true, reason: "NO_EXTERNAL_EVALUATOR" };
  }

  const active = await prisma.evaluationExternalAccessGrant.findFirst({
    where: {
      companyId,
      assignmentId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
  });
  if (active) {
    return { skipped: true, reason: "GRANT_EXISTS", grantId: active.id };
  }

  return issueExternalAccessGrant(prisma, {
    companyId,
    assignmentId,
    userId,
    revokeExisting: false,
  });
};

export const revokeExternalAccessGrants = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const count = await prisma.$transaction(async (tx) => {
    const result = await tx.evaluationExternalAccessGrant.updateMany({
      where: { companyId, assignmentId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (userId && result.count > 0) {
      await writeAuditLog(tx, {
        companyId,
        userId,
        action: "EVALUATION_EXTERNAL_ACCESS_REVOKED",
        entityType: "EVALUATION_ASSIGNMENT",
        entityId: assignmentId,
        newValues: { revokedCount: result.count },
      });
    }
    return result.count;
  });
  return { revokedCount: count };
};

export const resolveExternalAccessContext = async (
  prisma,
  { token, assignmentId, now = new Date() },
) => {
  if (!token) {
    throw createError("توکن دسترسی لازم است", 401, "EXTERNAL_ACCESS_INVALID");
  }

  const tokenHash = hashToken(token);
  const grant = await prisma.evaluationExternalAccessGrant.findFirst({
    where: { tokenHash },
    include: {
      externalContact: {
        select: { id: true, companyId: true, displayName: true, email: true, isActive: true },
      },
    },
  });

  assertGrantIsActive(grant, now);
  assertGrantMatchesAssignment(grant, assignmentId);

  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId: grant.companyId },
    include: { phases: true, cycle: true, evaluatee: { select: { id: true } } },
  });

  if (!assignment) {
    throw createError("تخصیص یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  if (assignment.evaluatorExternalContactId !== grant.externalContactId) {
    throw createError("مخاطب خارجی با تخصیص هم‌خوان نیست", 403, "EXTERNAL_ACCESS_MISMATCH");
  }

  if (!grant.externalContact?.isActive) {
    throw createError("مخاطب خارجی غیرفعال است", 403, "EXTERNAL_CONTACT_INACTIVE");
  }

  if (grant.externalContact.companyId !== grant.companyId) {
    throw createError("ناسازگاری tenant", 403, "EXTERNAL_ACCESS_TENANT_MISMATCH");
  }

  await prisma.evaluationExternalAccessGrant.update({
    where: { id: grant.id },
    data: { lastAccessAt: now },
  });

  return { grant, assignment, externalContact: grant.externalContact };
};