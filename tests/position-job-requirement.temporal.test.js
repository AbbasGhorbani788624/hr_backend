import assert from "node:assert/strict";
import { test } from "node:test";
import { findPositionJobRequirementOnDate } from "../src/modules/position-job-requirements/position-job-requirement-resolution.js";
import {
  createPositionJobRequirement,
  endPositionJobRequirement,
} from "../src/modules/position-job-requirements/position-job-requirement.service.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const positionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const jobId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const authPrisma = () => ({
  userCompanyRole: { findFirst: async () => ({ id: "r" }) },
  rolePermission: { findFirst: async () => ({ id: "p" }) },
  position: { findFirst: async () => ({ id: positionId }) },
  job: { findFirst: async () => ({ id: jobId }) },
});

test("findPositionJobRequirementOnDate picks row valid on asOfDate", async () => {
  const prisma = {
    positionJobRequirement: {
      findMany: async () => [
        {
          id: "past",
          validFrom: new Date("2020-01-01"),
          validTo: new Date("2024-01-01"),
          isPrimary: true,
        },
        {
          id: "current",
          validFrom: new Date("2024-01-01"),
          validTo: null,
          isPrimary: true,
        },
      ],
    },
  };

  const on2023 = await findPositionJobRequirementOnDate(prisma, {
    companyId,
    positionId,
    jobId,
    asOfDate: "2023-06-01",
  });
  assert.equal(on2023.id, "past");

  const on2025 = await findPositionJobRequirementOnDate(prisma, {
    companyId,
    positionId,
    jobId,
    asOfDate: "2025-06-01",
  });
  assert.equal(on2025.id, "current");
});

test("create rejects overlapping interval for same position-job pair", async () => {
  const prisma = {
    ...authPrisma(),
    positionJobRequirement: {
      findMany: async () => [
        {
          id: "existing",
          validFrom: new Date("2024-01-01"),
          validTo: null,
        },
      ],
    },
  };

  await assert.rejects(
    () =>
      createPositionJobRequirement(prisma, {
        userId,
        companyId,
        positionId,
        jobId,
        data: { validFrom: "2024-06-01" },
      }),
    (error) => error.code === "POSITION_JOB_REQUIREMENT_OVERLAP",
  );
});

test("future validFrom does not apply before start", async () => {
  const prisma = {
    positionJobRequirement: {
      findMany: async () => [
        {
          id: "future",
          validFrom: new Date("2030-01-01"),
          validTo: null,
          isPrimary: false,
        },
      ],
    },
  };

  const link = await findPositionJobRequirementOnDate(prisma, {
    companyId,
    positionId,
    jobId,
    asOfDate: "2025-01-01",
  });
  assert.equal(link, null);
});

test("end sets exclusive validTo", async () => {
  const updates = [];
  const prisma = {
    ...authPrisma(),
    positionJobRequirement: {
      findFirst: async () => ({
        id: "link-1",
        validFrom: new Date("2024-01-01"),
        validTo: null,
      }),
      update: async (args) => {
        updates.push(args);
        return {
          id: "link-1",
          companyId,
          positionId,
          jobId,
          isPrimary: true,
          validFrom: new Date("2024-01-01"),
          validTo: new Date(args.data.validTo),
          requiredExperience: null,
          allocationPercentage: null,
          description: null,
          position: { id: positionId, title: "P", positionCode: "POS" },
          job: { id: jobId, title: "J", jobCode: "JOB" },
        };
      },
    },
    auditLog: { create: async () => ({}) },
  };

  const result = await endPositionJobRequirement(prisma, {
    userId,
    companyId,
    linkId: "link-1",
    validTo: "2024-12-01",
  });
  assert.equal(result.validTo, "2024-12-01");
  assert.equal(updates.length, 1);
});