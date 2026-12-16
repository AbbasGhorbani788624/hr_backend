import { createError } from "../../errors/error.js";

export const extractExternalAccessToken = (request) => {
  const header = request.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice("Bearer ".length).trim();
  }
  if (typeof request.headers["x-evaluation-external-token"] === "string") {
    return request.headers["x-evaluation-external-token"].trim();
  }
  return null;
};

export const assertGrantIsActive = (grant, now = new Date()) => {
  if (!grant) {
    throw createError("دسترسی خارجی نامعتبر است", 401, "EXTERNAL_ACCESS_INVALID");
  }
  if (grant.revokedAt) {
    throw createError("لینک دسترسی لغو شده است", 401, "EXTERNAL_ACCESS_REVOKED");
  }
  if (new Date(grant.expiresAt) <= now) {
    throw createError("لینک دسترسی منقضی شده است", 401, "EXTERNAL_ACCESS_EXPIRED");
  }
};

export const assertGrantMatchesAssignment = (grant, assignmentId) => {
  if (grant.assignmentId !== assignmentId) {
    throw createError(
      "این لینک برای تخصیص دیگری صادر شده است",
      403,
      "EXTERNAL_ACCESS_ASSIGNMENT_MISMATCH",
    );
  }
};