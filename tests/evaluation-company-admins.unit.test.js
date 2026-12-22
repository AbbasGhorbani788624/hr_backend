import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertTopDownEvaluateeIsNotCompanyAdmin,
  assertTopDownEvaluateesRemain,
  excludeCompanyAdminEvaluateeIds,
} from "../src/modules/evaluations/evaluation-company-admins.service.js";

const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const adminId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const staffId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const prismaWithAdmins = (adminIds) => ({
  employee: {
    findMany: async ({ where }) => {
      assert.equal(where.companyId, companyId);
      assert.ok(where.person?.user?.companyRoles);
      return adminIds.map((id) => ({ id }));
    },
  },
});

test("excludeCompanyAdminEvaluateeIds removes company admins and keeps others", async () => {
  const result = await excludeCompanyAdminEvaluateeIds(
    prismaWithAdmins([adminId]),
    companyId,
    [adminId, staffId, adminId],
  );
  assert.deepEqual(result, [staffId]);
});

test("assertTopDownEvaluateesRemain throws when list is empty", () => {
  assert.throws(
    () => assertTopDownEvaluateesRemain([]),
    (error) =>
      error.code === "NO_ELIGIBLE_EVALUATEES" && error.statusCode === 422,
  );
});

test("assertTopDownEvaluateeIsNotCompanyAdmin rejects company admin", async () => {
  await assert.rejects(
    () =>
      assertTopDownEvaluateeIsNotCompanyAdmin(
        prismaWithAdmins([adminId]),
        companyId,
        adminId,
      ),
    (error) =>
      error.code === "COMPANY_ADMIN_NOT_TOP_DOWN_EVALUATEE" &&
      error.statusCode === 422,
  );
});

test("assertTopDownEvaluateeIsNotCompanyAdmin allows non-admin", async () => {
  await assertTopDownEvaluateeIsNotCompanyAdmin(
    prismaWithAdmins([adminId]),
    companyId,
    staffId,
  );
});
