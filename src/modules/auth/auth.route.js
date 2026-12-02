import * as authController from "./auth.controller.js";

const loginSchema = {
  body: {
    type: "object",
    required: ["identifier", "password"],
    additionalProperties: false,
    properties: {
      identifier: {
        type: "string",
        minLength: 3,
        maxLength: 100,
      },
      password: {
        type: "string",
        minLength: 5,
        maxLength: 20,
      },
    },
  },
};

const changeUsernameSchema = {
  body: {
    type: "object",
    required: ["username", "currentPassword"],
    additionalProperties: false,
    properties: {
      username: {
        type: "string",
        minLength: 3,
        maxLength: 100,
        pattern: "^[A-Za-z0-9._-]+$",
      },
      currentPassword: {
        type: "string",
        minLength: 1,
        maxLength: 72,
      },
    },
  },
};

const changePasswordSchema = {
  body: {
    type: "object",
    required: ["currentPassword", "newPassword"],
    additionalProperties: false,
    properties: {
      currentPassword: {
        type: "string",
        minLength: 5,
        maxLength: 20,
      },
      newPassword: {
        type: "string",
        minLength: 5,
        maxLength: 20,
      },
    },
  },
};

const superAdminProfileSchema = {
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: {
      firstName: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        pattern: ".*\\S.*",
      },
      lastName: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        pattern: ".*\\S.*",
      },
      email: { type: "string", format: "email", maxLength: 255 },
      currentPassword: { type: "string", minLength: 1, maxLength: 72 },
    },
  },
};

export default async function authRoutes(fastify) {
  // Login
  fastify.post(
    "/login",
    {
      schema: loginSchema,
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
        },
      },
    },
    authController.login,
  );

  // Refresh
  fastify.post("/refresh", authController.refresh);

  fastify.post("/logout", authController.logout);

  // Current authenticated user
  fastify.get(
    "/me",
    {
      preHandler: fastify.authenticate,
    },
    authController.me,
  );

  fastify.patch(
    "/me/profile",
    {
      schema: superAdminProfileSchema,
      preHandler: fastify.authenticate,
    },
    authController.updateSuperAdminProfile,
  );

  fastify.patch(
    "/me/username",
    {
      schema: changeUsernameSchema,
      preHandler: fastify.authenticate,
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
        },
      },
    },
    authController.changeUsername,
  );

  fastify.post(
    "/me/password",
    {
      schema: changePasswordSchema,
      preHandler: fastify.authenticate,
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
        },
      },
    },
    authController.changePassword,
  );
}
