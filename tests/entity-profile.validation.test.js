import assert from "node:assert/strict";
import { test } from "node:test";
import { assertEntityProfileOwnerShape } from "../src/modules/entity-profile/entity-profile.validation.js";
import {
  createAiRun,
  createDraftEntityProfile,
} from "../src/modules/entity-profile/entity-profile.service.js";

test("assertEntityProfileOwnerShape enforces COMPANY owner", () => {
  assert.doesNotThrow(() =>
    assertEntityProfileOwnerShape("COMPANY", {}),
  );
  assert.throws(
    () =>
      assertEntityProfileOwnerShape("COMPANY", {
        departmentId: "d",
      }),
    (error) => error.code === "ENTITY_PROFILE_OWNER_MISMATCH",
  );
});

test("assertEntityProfileOwnerShape enforces DEPARTMENT owner", () => {
  assert.throws(
    () => assertEntityProfileOwnerShape("DEPARTMENT", {}),
    (error) => error.code === "ENTITY_PROFILE_OWNER_REQUIRED",
  );
  assert.doesNotThrow(() =>
    assertEntityProfileOwnerShape("DEPARTMENT", {
      departmentId: "dep-1",
    }),
  );
});

test("createDraftEntityProfile creates profile and two sections", async () => {
  const created = [];
  const createMany = async ({ data }) => {
    created.push(...data);
    return { count: data.length };
  };
  const prisma = {
    $transaction: async (fn) =>
      fn({
        userCompanyRole: {
          findFirst: async ({ where }) =>
            where.role?.is?.code === "COMPANY_ADMIN" ? { id: "admin" } : null,
        },
        rolePermission: { findFirst: async () => null },
        userPositionScope: { findFirst: async () => null },
        user: { findUnique: async () => null },
        employeePositionAssignment: { findMany: async () => [] },
        positionPermission: { findMany: async () => [] },
        position: { findFirst: async () => null },
        department: { findFirst: async () => null },
        positionRelation: { findMany: async () => [] },
        entityProfile: {
          aggregate: async () => ({ _max: { version: null } }),
          create: async ({ data }) => ({
            id: "profile-1",
            ...data,
          }),
          findUnique: async () => ({
            id: "profile-1",
            sections: created,
          }),
        },
        entityProfileSection: { createMany },
      }),
  };

  const result = await createDraftEntityProfile(prisma, {
    companyId: "company-1",
    scope: "COMPANY",
    owner: {},
    createdById: "user-1",
  });

  assert.equal(result.id, "profile-1");
  assert.equal(created.length, 2);
  assert.deepEqual(
    created.map((item) => item.sectionType).sort(),
    ["COMPETENCY", "PERFORMANCE"],
  );
});

test("createAiRun returns existing row when idempotencyKey matches", async () => {
  const existing = { id: "run-1", status: "PENDING", inputHash: "hash" };
  const prisma = {
    $transaction: async (fn) =>
      fn({
        entityProfile: { findFirst: async () => null },
        aiRun: {
          findFirst: async () => existing,
          create: async () => {
            throw new Error("should not create");
          },
        },
      }),
  };

  const result = await createAiRun(prisma, {
    companyId: "company-1",
    scope: "JOB",
    owner: { jobId: "job-1" },
    targetSection: "COMPETENCY",
    inputSnapshot: { sample: true },
    inputHash: "hash",
    requestedById: "user-1",
    idempotencyKey: "idem-1",
  });

  assert.equal(result.id, "run-1");
});