import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPropagationEffectiveOnDate,
  positionMatchesPropagation,
} from "../src/modules/competency-effective/competency-effective-resolution.service.js";
import { collectDepartmentSubtreeIds } from "../src/modules/departments/department-tree.js";

test("isPropagationEffectiveOnDate rejects cancelled and out-of-range", () => {
  assert.equal(
    isPropagationEffectiveOnDate(
      { status: "CANCELLED", effectiveFrom: null, effectiveTo: null },
      "2024-06-01",
    ),
    false,
  );
  assert.equal(
    isPropagationEffectiveOnDate(
      {
        status: "ACTIVE",
        effectiveFrom: new Date("2024-07-01"),
        effectiveTo: null,
      },
      "2024-06-01",
    ),
    false,
  );
  assert.equal(
    isPropagationEffectiveOnDate(
      {
        status: "ACTIVE",
        effectiveFrom: new Date("2024-01-01"),
        effectiveTo: new Date("2024-05-31"),
      },
      "2024-06-01",
    ),
    false,
  );
  assert.equal(
    isPropagationEffectiveOnDate(
      {
        status: "ACTIVE",
        effectiveFrom: new Date("2024-01-01"),
        effectiveTo: null,
      },
      "2024-06-01",
    ),
    true,
  );
});

test("collectDepartmentSubtreeIds walks children", async () => {
  const companyId = "11111111-1111-4111-8111-111111111111";
  const root = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const child = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const prisma = {
    department: {
      findMany: async () => [
        { id: root, parentId: null },
        { id: child, parentId: root },
      ],
    },
  };
  const set = await collectDepartmentSubtreeIds(prisma, companyId, root);
  assert.equal(set.has(root), true);
  assert.equal(set.has(child), true);
});

test("positionMatchesPropagation handles DIRECT and SELECTED", async () => {
  const prisma = { department: { findMany: async () => [] } };
  const position = { id: "pos-1", departmentId: "dept-1" };
  assert.equal(
    await positionMatchesPropagation(
      prisma,
      {
        companyId: "c1",
        departmentId: "dept-1",
        scopeMode: "DIRECT_POSITIONS",
        positionTargets: [],
      },
      position,
    ),
    true,
  );
  assert.equal(
    await positionMatchesPropagation(
      prisma,
      {
        companyId: "c1",
        departmentId: "dept-2",
        scopeMode: "SELECTED_POSITIONS",
        positionTargets: [{ positionId: "pos-1" }],
      },
      position,
    ),
    true,
  );
});