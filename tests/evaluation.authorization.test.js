import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertEvaluationAssignmentReader,
  assertEvaluationAssignmentWrite,
  assertEvaluationCycleWrite,
  assertEvaluationSnapshotCapture,
} from "../src/modules/evaluations/evaluation.authorization.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyId = "11111111-1111-4111-8111-111111111111";
const otherCompanyId = "22222222-2222-4222-8222-222222222222";
const evaluateeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const makePrisma = ({
  tenant = true,
  companyAdmin = false,
  permissions = [],
} = {}) => {
  const grant = new Set(permissions);
  return {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        if (!tenant || where.companyId !== companyId) {
          return null;
        }
        if (where.userId !== userId) {
          return null;
        }
        if (where.role?.is?.code === "COMPANY_ADMIN") {
          return companyAdmin ? { id: "admin" } : null;
        }
        return tenant ? { id: "member" } : null;
      },
    },
    userPositionScope: { findFirst: async () => null },
    rolePermission: {
      findFirst: async ({ where }) => {
        const code = where.permission?.code;
        if (grant.has(code)) {
          return { id: "perm" };
        }
        return null;
      },
    },
    user: {
      findUnique: async ({ where }) => {
        if (where.id !== userId) {
          return { person: null };
        }
        return {
          person: {
            employee: { id: evaluateeId, companyId },
          },
        };
      },
    },
  };
};

test("assertEvaluationCycleWrite allows COMPANY_ADMIN", async () => {
  const prisma = makePrisma({ tenant: true, companyAdmin: true });
  await assertEvaluationCycleWrite(prisma, userId, companyId);
});

test("assertEvaluationCycleWrite allows custom role with evaluation.cycles.write", async () => {
  const prisma = makePrisma({
    permissions: [PERMISSIONS.EVALUATION_CYCLES_WRITE],
  });
  await assertEvaluationCycleWrite(prisma, userId, companyId);
});

test("assertEvaluationCycleWrite rejects tenant member without permission", async () => {
  const prisma = makePrisma();
  await assert.rejects(
    () => assertEvaluationCycleWrite(prisma, userId, companyId),
    (error) => error.statusCode === 403 && error.code === "FORBIDDEN",
  );
});

test("assertEvaluationCycleWrite rejects cross-company tenant", async () => {
  const prisma = makePrisma({ tenant: true, companyAdmin: true });
  await assert.rejects(
    () => assertEvaluationCycleWrite(prisma, userId, otherCompanyId),
    (error) => error.statusCode === 403,
  );
});

test("assertEvaluationAssignmentWrite requires evaluation.assignments.write", async () => {
  const prisma = makePrisma({
    permissions: [PERMISSIONS.EVALUATION_ASSIGNMENTS_WRITE],
  });
  await assertEvaluationAssignmentWrite(prisma, userId, companyId);
});

test("assertEvaluationAssignmentWrite rejects without permission", async () => {
  const prisma = makePrisma();
  await assert.rejects(
    () => assertEvaluationAssignmentWrite(prisma, userId, companyId),
    (error) => error.code === "FORBIDDEN",
  );
});

test("assertEvaluationSnapshotCapture still honors snapshot.capture permission", async () => {
  const prisma = makePrisma({
    permissions: [PERMISSIONS.EVALUATION_SNAPSHOT_CAPTURE],
  });
  await assertEvaluationSnapshotCapture(prisma, userId, companyId);
});

test("assertEvaluationAssignmentReader allows evaluatee", async () => {
  const prisma = makePrisma();
  await assertEvaluationAssignmentReader(prisma, {
    userId,
    companyId,
    assignment: { evaluatorEmployeeId: "x", evaluateeEmployeeId: evaluateeId },
  });
});

test("assertEvaluationAssignmentReader allows assignments.read permission", async () => {
  const prisma = makePrisma({
    permissions: [PERMISSIONS.EVALUATION_ASSIGNMENTS_READ],
  });
  await assertEvaluationAssignmentReader(prisma, {
    userId,
    companyId,
    assignment: { evaluatorEmployeeId: "x", evaluateeEmployeeId: "y" },
  });
});