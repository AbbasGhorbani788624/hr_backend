import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import authRoutes from "../src/modules/auth/auth.route.js";
import {
  changePassword,
  changeUsername,
  updateSuperAdminProfile,
} from "../src/modules/auth/auth.service.js";
import { comparePassword, hashPassword } from "../src/utils/auth.js";

const userId = "11111111-1111-4111-8111-111111111111";
const currentPassword = "current-password-value";

test("credential routes reject invalid request bodies", async () => {
  const app = Fastify();
  app.decorate("authenticate", async () => {});
  await app.register(authRoutes, { prefix: "/api/auth" });

  const usernameResponse = await app.inject({
    method: "PATCH",
    url: "/api/auth/me/username",
    payload: { username: "invalid username", currentPassword },
  });
  const passwordResponse = await app.inject({
    method: "POST",
    url: "/api/auth/me/password",
    payload: { currentPassword, newPassword: "short" },
  });

  assert.equal(usernameResponse.statusCode, 400);
  assert.equal(passwordResponse.statusCode, 400);

  await app.close();
});

const makeUser = async (overrides = {}) => ({
  id: userId,
  username: "current.user",
  email: "user@example.com",
  isActive: true,
  passwordHash: await hashPassword(currentPassword),
  ...overrides,
});

test("changeUsername verifies the current password and returns the safe updated user", async () => {
  const user = await makeUser();
  let updateArgs;
  const fastify = {
    prisma: {
      user: {
        findUnique: async () => user,
        update: async (args) => {
          updateArgs = args;
          return {
            ...user,
            username: args.data.username,
            person: null,
            companyRoles: [],
          };
        },
      },
    },
  };

  const result = await changeUsername(fastify, {
    userId,
    username: " updated.user ",
    currentPassword,
  });

  assert.equal(updateArgs.data.username, "updated.user");
  assert.equal(result.username, "updated.user");
  assert.equal("passwordHash" in result, false);
});

test("changeUsername rejects an incorrect current password without updating", async () => {
  const user = await makeUser();
  let updateCalled = false;
  const fastify = {
    prisma: {
      user: {
        findUnique: async () => user,
        update: async () => {
          updateCalled = true;
        },
      },
    },
  };

  await assert.rejects(
    changeUsername(fastify, {
      userId,
      username: "updated.user",
      currentPassword: "wrong-password",
    }),
    { statusCode: 401, code: "INVALID_PASSWORD" },
  );
  assert.equal(updateCalled, false);
});

test("changeUsername maps a unique username conflict to a conflict response", async () => {
  const user = await makeUser();
  const duplicate = Object.assign(new Error("duplicate username"), {
    code: "P2002",
  });
  const fastify = {
    prisma: {
      user: {
        findUnique: async () => user,
        update: async () => {
          throw duplicate;
        },
      },
    },
  };

  await assert.rejects(
    changeUsername(fastify, {
      userId,
      username: "taken.username",
      currentPassword,
    }),
    { statusCode: 409, code: "USERNAME_TAKEN" },
  );
});

test("changePassword atomically stores the new hash and revokes every active session", async () => {
  const user = await makeUser();
  let userUpdate;
  let sessionUpdate;
  const fastify = {
    prisma: {
      user: {
        findUnique: async () => user,
      },
      $transaction: async (callback) =>
        callback({
          user: {
            updateMany: async (args) => {
              userUpdate = args;
              return { count: 1 };
            },
          },
          userSession: {
            updateMany: async (args) => {
              sessionUpdate = args;
              return { count: 2 };
            },
          },
        }),
    },
  };

  await changePassword(fastify, {
    userId,
    currentPassword,
    newPassword: "a-stronger-new-password",
  });

  assert.equal(userUpdate.where.passwordHash, user.passwordHash);
  assert.equal(
    await comparePassword("a-stronger-new-password", userUpdate.data.passwordHash),
    true,
  );
  assert.deepEqual(sessionUpdate.where, { userId, revokedAt: null });
  assert.ok(sessionUpdate.data.revokedAt instanceof Date);
});

test("changePassword leaves sessions untouched if the password changed concurrently", async () => {
  const user = await makeUser();
  let sessionsRevoked = false;
  const fastify = {
    prisma: {
      user: {
        findUnique: async () => user,
      },
      $transaction: async (callback) =>
        callback({
          user: {
            updateMany: async () => ({ count: 0 }),
          },
          userSession: {
            updateMany: async () => {
              sessionsRevoked = true;
            },
          },
        }),
    },
  };

  await assert.rejects(
    changePassword(fastify, {
      userId,
      currentPassword,
      newPassword: "a-stronger-new-password",
    }),
    { statusCode: 409, code: "PASSWORD_CHANGE_CONFLICT" },
  );
  assert.equal(sessionsRevoked, false);
});

test("updateSuperAdminProfile updates the account name and email with password confirmation", async () => {
  const user = await makeUser();
  const person = { id: "person-id", firstName: "Old", lastName: "Name" };
  let emailUpdate;
  let personUpdate;
  const prisma = {
    userCompanyRole: {
      findFirst: async () => ({ id: "super-admin-assignment" }),
    },
    user: {
      findUnique: async ({ select }) =>
        select
          ? {
              email: user.email,
              passwordHash: user.passwordHash,
              personId: "person-id",
              isActive: true,
            }
          : {
              ...user,
              email: emailUpdate?.email ?? user.email,
              person: { ...person },
              companyRoles: [],
            },
      update: async ({ data }) => {
        emailUpdate = data;
      },
    },
    person: {
      update: async ({ data }) => {
        personUpdate = data;
        Object.assign(person, data);
      },
    },
    employee: {
      findFirst: async () => null,
    },
    $transaction: async (callback) => callback(prisma),
  };

  const updatedUser = await updateSuperAdminProfile(
    { prisma },
    {
      userId,
      firstName: " New ",
      lastName: " Name ",
      email: "NEW@example.com",
      currentPassword,
    },
  );

  assert.deepEqual(emailUpdate, { email: "new@example.com" });
  assert.deepEqual(personUpdate, { firstName: "New", lastName: "Name" });
  assert.equal(updatedUser.email, "new@example.com");
  assert.equal(updatedUser.person.firstName, "New");
});

test("updateSuperAdminProfile rejects email change without valid current password", async () => {
  const user = await makeUser();
  let emailUpdated = false;
  const prisma = {
    userCompanyRole: {
      findFirst: async () => ({ id: "super-admin-assignment" }),
    },
    user: {
      findUnique: async () => ({
        email: user.email,
        passwordHash: user.passwordHash,
        personId: "person-id",
        isActive: true,
      }),
      update: async () => {
        emailUpdated = true;
      },
    },
    $transaction: async (callback) => callback(prisma),
  };

  await assert.rejects(
    updateSuperAdminProfile(
      { prisma },
      { userId, email: "new@example.com", currentPassword: "wrong-password" },
    ),
    { statusCode: 401, code: "INVALID_PASSWORD" },
  );
  assert.equal(emailUpdated, false);
});
