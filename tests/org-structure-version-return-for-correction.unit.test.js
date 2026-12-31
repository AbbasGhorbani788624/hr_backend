import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ORG_STRUCTURE_VERSION_RETURNED_FOR_CORRECTION_EVENT,
  returnOrgStructureVersionForCorrection,
} from "../src/modules/org-structure-version/org-structure-version-workflow.service.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const versionId = "22222222-2222-4222-8222-222222222222";
const actorUserId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const approvedAt = new Date("2025-06-01T10:00:00.000Z");

const approvedVersion = () => ({
  id: versionId,
  companyId,
  versionNumber: 3,
  title: "Test",
  status: "APPROVED",
  captureAsOfDate: new Date("2025-01-01"),
  validFrom: new Date("2025-05-01"),
  validTo: null,
  resolutionReference: "REF-1",
  approvalNote: "note",
  approvedAt,
  approvedById: actorUserId,
  publishedAt: null,
  operationalAppliedAt: null,
  createdById: actorUserId,
});

const makeAuthPrisma = ({ allowApprove = true } = {}) => ({
  userCompanyRole: {
    findFirst: async ({ where }) =>
      where.role?.is?.code === "COMPANY_ADMIN" ? { id: "admin" } : null,
  },
  rolePermission: {
    findFirst: async ({ where }) =>
      allowApprove && where.permission?.code === PERMISSIONS.ORG_STRUCTURE_VERSION_APPROVE
        ? { id: "p" }
        : null,
  },
});

test("return for correction requires reason", async () => {
  const prisma = makeAuthPrisma();
  await assert.rejects(
    () =>
      returnOrgStructureVersionForCorrection(prisma, {
        companyId,
        versionId,
        actorUserId,
        correctionReason: "   ",
      }),
    (error) => error.code === "ORG_STRUCTURE_VERSION_CORRECTION_REASON_REQUIRED",
  );
});

test("return for correction rejects published version", async () => {
  const prisma = {
    ...makeAuthPrisma(),
    $transaction: async (cb) => {
      const tx = {
        orgStructureVersion: {
          findFirst: async () => ({
            ...approvedVersion(),
            status: "PUBLISHED",
            publishedAt: new Date(),
          }),
        },
      };
      return cb(tx);
    },
  };
  await assert.rejects(
    () =>
      returnOrgStructureVersionForCorrection(prisma, {
        companyId,
        versionId,
        actorUserId,
        correctionReason: "fix capacity",
      }),
    (error) =>
      error.code === "ORG_STRUCTURE_VERSION_LOCKED" ||
      error.code === "ORG_STRUCTURE_VERSION_INVALID_STATUS_FOR_CORRECTION",
  );
});

test("return for correction preserves approval in history metadata", async () => {
  let historyMeta = null;
  let updatedData = null;

  const prisma = {
    ...makeAuthPrisma(),
    $transaction: async (cb) => {
      const tx = {
        orgStructureVersion: {
          findFirst: async () => approvedVersion(),
          update: async ({ data }) => {
            updatedData = data;
            return { ...approvedVersion(), ...data, approvedAt: null };
          },
        },
        orgStructureVersionStatusHistory: {
          create: async ({ data }) => {
            historyMeta = data.metadata;
            return { id: "h1" };
          },
        },
        auditLog: { create: async () => {} },
      };
      return cb(tx);
    },
  };

  const result = await returnOrgStructureVersionForCorrection(prisma, {
    companyId,
    versionId,
    actorUserId,
    correctionReason: "ظرفیت پست مدیرعامل",
  });

  assert.equal(result.status, "PROPOSED");
  assert.equal(updatedData.status, "PROPOSED");
  assert.equal(updatedData.approvedById, null);
  assert.equal(historyMeta.eventType, ORG_STRUCTURE_VERSION_RETURNED_FOR_CORRECTION_EVENT);
  assert.equal(historyMeta.invalidatedApproval.approvedById, actorUserId);
  assert.equal(historyMeta.correctionReason, "ظرفیت پست مدیرعامل");
});

test("proposed version rejects return for correction", async () => {
  const prisma = {
    ...makeAuthPrisma(),
    $transaction: async (cb) => {
      const tx = {
        orgStructureVersion: {
          findFirst: async () => ({ ...approvedVersion(), status: "PROPOSED" }),
        },
      };
      return cb(tx);
    },
  };
  await assert.rejects(
    () =>
      returnOrgStructureVersionForCorrection(prisma, {
        companyId,
        versionId,
        actorUserId,
        correctionReason: "x",
      }),
    (error) => error.code === "ORG_STRUCTURE_VERSION_ALREADY_EDITABLE",
  );
});