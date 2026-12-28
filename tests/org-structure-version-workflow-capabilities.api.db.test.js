import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";
import { hashPassword } from "../src/utils/auth.js";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  injectWithCookies,
  login,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";
import { createOrgStructureVersionFromLive } from "../src/modules/org-structure-version/org-structure-version.service.js";
import {
  approveOrgStructureVersion,
  publishOrgStructureVersion,
} from "../src/modules/org-structure-version/org-structure-version-workflow.service.js";

/** @type {import('fastify').FastifyInstance | undefined} */
let app;

/** @type {import('@prisma/client').PrismaClient | undefined} */
let prisma;

/** @type {string | undefined} */
let superAdminUserId;

before(async (t) => {
  if (skipWithoutDatabase(t)) return;
  ensureJwtSecrets();
  if (!ensureSuperAdminSeedVars(t)) return;
  await applyGoalAlignmentConstraints();
  const appModule = await import("../src/app.js");
  app = appModule.default;
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
  const user = await prisma.user.findFirst({
    where: { username: process.env.SUPER_ADMIN_USERNAME },
    select: { id: true },
  });
  superAdminUserId = user?.id;
});

after(async () => {
  await prisma?.$disconnect();
});

const CAPS_URL = (prefix) => `${prefix}/org-structure/versions/workflow-capabilities`;

/**
 * @param {string} companyId
 * @param {string} tag
 * @param {string[]} permissionCodes
 */
const createTenantUserWithPermissions = async (companyId, tag, permissionCodes) => {
  const username = `osvrbac_${tag}_${permissionCodes.length}_${randomUUID().slice(0, 6)}`;
  const password = "Passw0rd!";
  const person = await prisma.person.create({
    data: { firstName: "R", lastName: "BAC" },
  });
  const user = await prisma.user.create({
    data: {
      personId: person.id,
      username,
      email: `${username}@example.com`,
      passwordHash: await hashPassword(password),
    },
  });
  const role = await prisma.role.create({
    data: {
      companyId,
      name: `OSV ${tag}`,
      code: `OSV_${tag}_${randomUUID().slice(0, 8)}`,
      isSystem: false,
    },
  });
  for (const code of permissionCodes) {
    const permission = await prisma.permission.findFirst({
      where: { code },
      select: { id: true },
    });
    assert.ok(permission, `permission missing in catalog: ${code}`);
    await prisma.rolePermission.create({
      data: { roleId: role.id, permissionId: permission.id },
    });
  }
  await prisma.userCompanyRole.create({
    data: { userId: user.id, companyId, roleId: role.id },
  });
  return { username, password };
};

const getCaps = async (cookies, prefix) => {
  const res = await injectWithCookies(app, cookies, {
    method: "GET",
    url: CAPS_URL(prefix),
  });
  return res;
};

const assertCapsBody = (res, expected) => {
  assert.equal(res.statusCode, 200, res.payload);
  const body = res.json();
  assert.equal(body.success, true);
  assert.deepEqual(body.data, expected);
};

test("workflow-capabilities and mutations align with custom-role RBAC", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!app || !prisma || !superAdminUserId) {
    t.skip("missing harness");
    return;
  }

  const tag = uniqueRunTag();
  const superLogin = await login(
    app,
    process.env.SUPER_ADMIN_USERNAME,
    process.env.SUPER_ADMIN_PASSWORD,
  );

  const adminPassword = "Passw0rd!";
  const adminUsername = `osv_admin_${tag}`;
  const createCompanyRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `OSV RBAC ${tag}`,
        industry: "Technology",
        region: "IRAN",
      },
      admin: {
        firstName: "A",
        lastName: "D",
        username: adminUsername,
        email: `${adminUsername}@example.com`,
        password: adminPassword,
      },
    },
  });
  assert.equal(createCompanyRes.statusCode, 201, createCompanyRes.payload);
  const companyId = createCompanyRes.json().data.id;
  const prefix = `/api/companies/${companyId}`;
  const adminUser = await prisma.user.findFirst({
    where: { username: adminUsername },
    select: { id: true },
  });
  assert.ok(adminUser);

  const proposedId = await createOrgStructureVersionFromLive(prisma, {
    companyId,
    actorUserId: adminUser.id,
    title: `Proposed ${tag}`,
  }).then((v) => v.id);

  const approvedId = await createOrgStructureVersionFromLive(prisma, {
    companyId,
    actorUserId: adminUser.id,
    title: `Approved ${tag}`,
  }).then((v) => v.id);
  await approveOrgStructureVersion(prisma, {
    companyId,
    versionId: approvedId,
    actorUserId: adminUser.id,
    effectiveFrom: "2025-01-01",
  });

  const publishedId = approvedId;
  await publishOrgStructureVersion(prisma, {
    companyId,
    versionId: publishedId,
    actorUserId: adminUser.id,
  });

  const allFalse = {
    canCreate: false,
    canApprove: false,
    canPublish: false,
    canActivate: false,
  };

  // --- Read only ---
  const readOnly = await createTenantUserWithPermissions(companyId, `${tag}_ro`, [
    PERMISSIONS.DEPARTMENTS_READ,
  ]);
  const readOnlyLogin = await login(app, readOnly.username, readOnly.password);
  assertCapsBody(await getCaps(readOnlyLogin.cookies, prefix), allFalse);

  const listRes = await injectWithCookies(app, readOnlyLogin.cookies, {
    method: "GET",
    url: `${prefix}/org-structure/versions`,
  });
  assert.equal(listRes.statusCode, 200);

  const createRes = await injectWithCookies(app, readOnlyLogin.cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/from-live`,
    payload: { title: `X ${tag}` },
  });
  assert.equal(createRes.statusCode, 403);
  assert.equal(createRes.json().code, "DEPARTMENT_WRITE_FORBIDDEN");

  const approveRes = await injectWithCookies(app, readOnlyLogin.cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/${proposedId}/approve`,
    payload: { effectiveFrom: "2025-02-01" },
  });
  assert.equal(approveRes.statusCode, 403);
  assert.equal(approveRes.json().code, "ORG_STRUCTURE_VERSION_APPROVE_FORBIDDEN");

  const publishRes = await injectWithCookies(app, readOnlyLogin.cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/${approvedId}/publish`,
    payload: {},
  });
  assert.equal(publishRes.statusCode, 403);
  assert.equal(publishRes.json().code, "ORG_STRUCTURE_VERSION_PUBLISH_FORBIDDEN");

  const activateRes = await injectWithCookies(app, readOnlyLogin.cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/${publishedId}/activate`,
    payload: {},
  });
  assert.equal(activateRes.statusCode, 403);
  assert.equal(activateRes.json().code, "ORG_STRUCTURE_VERSION_PUBLISH_FORBIDDEN");

  // --- Read + approve, no publish ---
  const approveOnly = await createTenantUserWithPermissions(companyId, `${tag}_ap`, [
    PERMISSIONS.DEPARTMENTS_READ,
    PERMISSIONS.ORG_STRUCTURE_VERSION_APPROVE,
  ]);
  const approveOnlyLogin = await login(app, approveOnly.username, approveOnly.password);
  assertCapsBody(await getCaps(approveOnlyLogin.cookies, prefix), {
    ...allFalse,
    canApprove: true,
  });

  assert.equal(
    (
      await injectWithCookies(app, approveOnlyLogin.cookies, {
        method: "POST",
        url: `${prefix}/org-structure/versions/${proposedId}/approve`,
        payload: { effectiveFrom: "2025-03-01" },
      })
    ).statusCode,
    200,
  );

  assert.equal(
    (
      await injectWithCookies(app, approveOnlyLogin.cookies, {
        method: "POST",
        url: `${prefix}/org-structure/versions/${approvedId}/publish`,
        payload: {},
      })
    ).json().code,
    "ORG_STRUCTURE_VERSION_PUBLISH_FORBIDDEN",
  );

  assert.equal(
    (
      await injectWithCookies(app, approveOnlyLogin.cookies, {
        method: "POST",
        url: `${prefix}/org-structure/versions/${publishedId}/activate`,
        payload: {},
      })
    ).statusCode,
    403,
  );

  // --- Read + publish, no approve ---
  const publishOnly = await createTenantUserWithPermissions(companyId, `${tag}_pub`, [
    PERMISSIONS.DEPARTMENTS_READ,
    PERMISSIONS.ORG_STRUCTURE_VERSION_PUBLISH,
  ]);
  const publishOnlyLogin = await login(app, publishOnly.username, publishOnly.password);
  assertCapsBody(await getCaps(publishOnlyLogin.cookies, prefix), {
    ...allFalse,
    canPublish: true,
    canActivate: true,
  });

  const proposedForApproveDeny = await createOrgStructureVersionFromLive(prisma, {
    companyId,
    actorUserId: adminUser.id,
    title: `Approve deny ${tag}`,
  }).then((v) => v.id);
  assert.equal(
    (
      await injectWithCookies(app, publishOnlyLogin.cookies, {
        method: "POST",
        url: `${prefix}/org-structure/versions/${proposedForApproveDeny}/approve`,
        payload: { effectiveFrom: "2025-04-01" },
      })
    ).json().code,
    "ORG_STRUCTURE_VERSION_APPROVE_FORBIDDEN",
  );

  const proposedForPub = await createOrgStructureVersionFromLive(prisma, {
    companyId,
    actorUserId: adminUser.id,
    title: `Pub target ${tag}`,
  }).then((v) => v.id);
  await approveOrgStructureVersion(prisma, {
    companyId,
    versionId: proposedForPub,
    actorUserId: adminUser.id,
    effectiveFrom: "2025-05-01",
  });
  assert.equal(
    (
      await injectWithCookies(app, publishOnlyLogin.cookies, {
        method: "POST",
        url: `${prefix}/org-structure/versions/${proposedForPub}/publish`,
        payload: {},
      })
    ).statusCode,
    200,
  );

  // --- No read (tenant member but no departments.read) ---
  const noRead = await createTenantUserWithPermissions(companyId, `${tag}_nr`, [
    PERMISSIONS.ORG_STRUCTURE_VERSION_APPROVE,
  ]);
  const noReadLogin = await login(app, noRead.username, noRead.password);
  const noReadCaps = await getCaps(noReadLogin.cookies, prefix);
  assert.equal(noReadCaps.statusCode, 403);
  assert.equal(noReadCaps.json().code, "DEPARTMENT_READ_FORBIDDEN");

  assert.equal(
    (
      await injectWithCookies(app, noReadLogin.cookies, {
        method: "GET",
        url: `${prefix}/org-structure/versions`,
      })
    ).statusCode,
    403,
  );

  // --- No activate (read + approve only; caps already tested above) re-assert activate 403 ---
  const noActivateLogin = approveOnlyLogin;
  const capsNoAct = await getCaps(noActivateLogin.cookies, prefix);
  assert.equal(capsNoAct.json().data.canActivate, false);
  assert.equal(
    (
      await injectWithCookies(app, noActivateLogin.cookies, {
        method: "POST",
        url: `${prefix}/org-structure/versions/${publishedId}/activate`,
        payload: {},
      })
    ).statusCode,
    403,
  );
});