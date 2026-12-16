import assert from "node:assert/strict";
import { test } from "node:test";
import { assertCanDeactivateUser } from "../src/modules/shared/user-account-security.js";

test("concurrent last-Super-Admin deactivations serialize through the database lock", async () => {
  let activeSuperAdminCount = 2;
  let transactionTail = Promise.resolve();

  const acquireLock = async () => {
    let releaseCurrent;
    const nextTransaction = new Promise((resolve) => {
      releaseCurrent = resolve;
    });
    const previousTransaction = transactionTail;
    transactionTail = previousTransaction.then(() => nextTransaction);
    await previousTransaction;
    return releaseCurrent;
  };

  const deactivateInTransaction = async (userId) => {
    let releaseLock;
    const tx = {
      $queryRaw: async () => {
        releaseLock = await acquireLock();
      },
      user: {
        findUnique: async () => ({
          isActive: true,
          companyRoles: [
            {
              role: { companyId: null, code: "SUPER_ADMIN" },
            },
          ],
        }),
        count: async () => activeSuperAdminCount,
      },
    };

    try {
      await assertCanDeactivateUser(tx, userId);
      activeSuperAdminCount -= 1;
      return "deactivated";
    } finally {
      releaseLock?.();
    }
  };

  const results = await Promise.allSettled([
    deactivateInTransaction("admin-one"),
    deactivateInTransaction("admin-two"),
  ]);
  const successful = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");

  assert.equal(successful.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "LAST_SUPER_ADMIN");
  assert.equal(activeSuperAdminCount, 1);
});
