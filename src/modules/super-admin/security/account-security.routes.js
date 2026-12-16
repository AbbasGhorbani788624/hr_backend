import requireSuperAdmin from "./access.js";
import * as securityController from "./account-security.controller.js";

const passwordProperties = {
  currentPassword: { type: "string", minLength: 5, maxLength: 72 },
};

const passwordConfirmationSchema = {
  body: {
    type: "object",
    required: ["currentPassword"],
    additionalProperties: false,
    properties: passwordProperties,
  },
};

const sessionParamsSchema = {
  type: "object",
  required: ["sessionId"],
  additionalProperties: false,
  properties: {
    sessionId: { type: "string", format: "uuid" },
  },
};

const changePasswordSchema = {
  body: {
    type: "object",
    required: ["currentPassword", "newPassword"],
    additionalProperties: false,
    properties: {
      currentPassword: passwordProperties.currentPassword,
      newPassword: { type: "string", minLength: 5, maxLength: 20 },
    },
  },
};

export default async function superAdminAccountSecurityRoutes(fastify) {
  const protectedBySuperAdmin = [fastify.authenticate, requireSuperAdmin];
  const reauthenticatedMutation = {
    ...passwordConfirmationSchema,
    preHandler: protectedBySuperAdmin,
    config: {
      rateLimit: { max: 5, timeWindow: "1 minute" },
    },
  };

  fastify.get(
    "/sessions",
    { preHandler: protectedBySuperAdmin },
    securityController.listSessions,
  );
  fastify.delete(
    "/sessions/:sessionId",
    {
      schema: {
        params: sessionParamsSchema,
        body: passwordConfirmationSchema.body,
      },
      preHandler: protectedBySuperAdmin,
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
    },
    securityController.revokeSession,
  );
  fastify.post(
    "/sessions/revoke-others",
    reauthenticatedMutation,
    securityController.revokeOtherSessionsHandler,
  );
  fastify.post(
    "/password",
    {
      schema: changePasswordSchema,
      preHandler: protectedBySuperAdmin,
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
    },
    securityController.changePassword,
  );
}
