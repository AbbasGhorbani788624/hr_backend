import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEPARTMENT_ACTIONS,
  assertDepartmentActor,
} from "../src/modules/departments/department.authorization.js";
import { resolveDepartmentManager } from "../src/modules/departments/department-manager.resolver.js";
import {
  assertValidManagerPosition,
  assertValidParentDepartment,
} from "../src/modules/departments/department.validation.js";
import { resolveWorkDepartmentId } from "../src/modules/departments/work-department.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const departmentId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const parentId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const managerPositionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const childDeptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const makeDepartmentAuthTx = ({ permissions = [], departmentScoped = false } = {}) => ({
  userCompanyRole: {
    findFirst: async ({ where }) => {
      if (
        where.role?.is?.code === "COMPANY_ADMIN" &&
        where.role?.is?.companyId === null
      ) {
        return null;
      }
      if (where.role?.is?.code === "SUPER_ADMIN") {
        return null;
      }
      return null;
    },
  },
  rolePermission: {
    findFirst: async ({ where }) => {
      const code = where.permission?.code;
      if (code && permissions.includes(code)) {
        return { id: "grant" };
      }
      return null;
    },
  },
  userPositionScope: {
    findFirst: async ({ where }) =>
      departmentScoped && where.departmentId === departmentId ? { id: "s1" } : null,
  },
});

test("assertDepartmentActor allows department scope read", async () => {
  const prisma = makeDepartmentAuthTx({ departmentScoped: true });

  await assertDepartmentActor(prisma, {
    userId,
    companyId,
    departmentId,
    action: DEPARTMENT_ACTIONS.READ,
  });
});

test("assertDepartmentActor rejects department scope write", async () => {
  const prisma = makeDepartmentAuthTx({ departmentScoped: true });

  await assert.rejects(
    () =>
      assertDepartmentActor(prisma, {
        userId,
        companyId,
        departmentId,
        action: DEPARTMENT_ACTIONS.WRITE,
      }),
    { code: "DEPARTMENT_WRITE_FORBIDDEN" },
  );
});

test("assertValidParentDepartment rejects self parent", async () => {
  const tx = { department: { findFirst: async () => null } };
  await assert.rejects(
    () => assertValidParentDepartment(tx, companyId, departmentId, departmentId),
    { code: "DEPARTMENT_PARENT_SELF" },
  );
});

test("assertValidManagerPosition accepts parent manager seat", async () => {
  const txInUnit = {
    position: {
      findFirst: async () => ({
        id: managerPositionId,
        departmentId: childDeptId,
      }),
    },
    department: {
      findFirst: async () => ({ parentId }),
    },
  };

  await assertValidManagerPosition(txInUnit, companyId, childDeptId, managerPositionId);

  const txParentManager = {
    position: {
      findFirst: async () => ({
        id: managerPositionId,
        departmentId: null,
      }),
    },
    department: {
      findFirst: async ({ where }) => {
        if (where.id === parentId) {
          return { managerPositionId };
        }
        if (where.id === childDeptId) {
          return { parentId };
        }
        return null;
      },
    },
  };

  await assertValidManagerPosition(
    txParentManager,
    companyId,
    childDeptId,
    managerPositionId,
  );
});

test("resolveDepartmentManager returns employee for active assignment", async () => {
  const prisma = {
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "a1",
          employeeId: "emp1",
          positionId: managerPositionId,
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01"),
          endDate: null,
          employee: {
            id: "emp1",
            person: { firstName: "Ali", lastName: "Rezaei" },
          },
        },
      ],
    },
  };

  const resolved = await resolveDepartmentManager(prisma, {
    companyId,
    departmentId,
    managerPositionId,
    asOfDate: "2024-06-01",
  });

  assert.equal(resolved.managerEmployee?.id, "emp1");
  assert.equal(resolved.managerEmployee?.firstName, "Ali");
});

test("resolveDepartmentManager returns null without assignment", async () => {
  const prisma = {
    employeePositionAssignment: { findMany: async () => [] },
  };

  const resolved = await resolveDepartmentManager(prisma, {
    companyId,
    departmentId,
    managerPositionId,
    asOfDate: "2024-06-01",
  });

  assert.equal(resolved.managerEmployee, null);
});

test("resolveWorkDepartmentId prefers explicit work department", () => {
  const id = resolveWorkDepartmentId(
    { workDepartmentId: "w1" },
    { departmentId: "p1" },
  );
  assert.equal(id, "w1");
  assert.equal(resolveWorkDepartmentId({ workDepartmentId: null }, { departmentId: "p1" }), "p1");
});