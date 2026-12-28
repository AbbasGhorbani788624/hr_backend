import assert from "node:assert/strict";
import test from "node:test";
import {
  allocateDraftVersionCode,
  computeNextDraftSequentialCode,
} from "../src/modules/org-structure-version/org-structure-version-draft-code-allocation.service.js";
import { formatSequentialCode } from "../src/services/company-code-sequence.service.js";

test("computeNextDraftSequentialCode starts at 1 on empty snapshot codes", () => {
  const code = computeNextDraftSequentialCode([], "UNIT");
  assert.equal(code, formatSequentialCode("UNIT", 1, 5));
});

test("computeNextDraftSequentialCode increments sequential max within version", () => {
  const code = computeNextDraftSequentialCode(["UNIT-00001", "UNIT-00003", "BOARD"], "UNIT");
  assert.equal(code, "UNIT-00004");
});

test("computeNextDraftSequentialCode skips manual collision on next sequential", () => {
  const code = computeNextDraftSequentialCode(["UNIT-00001", "UNIT-00002"], "UNIT");
  assert.equal(code, "UNIT-00003");
});

test("computeNextDraftSequentialCode supports POS and JOB keys", () => {
  assert.equal(computeNextDraftSequentialCode([], "POS"), "POS-00001");
  assert.equal(computeNextDraftSequentialCode(["JOB-00005"], "JOB"), "JOB-00006");
});

test("allocateDraftVersionCode reads only snapshot rows for the version", async () => {
  const queries = [];
  const tx = {
    orgStructureVersionDepartment: {
      findMany: async (args) => {
        queries.push({ model: "department", args });
        return [{ code: "UNIT-00002" }];
      },
    },
  };

  const code = await allocateDraftVersionCode(tx, {
    companyId: "c1111111-1111-4111-8111-111111111111",
    versionId: "v2222222-2222-4222-8222-222222222222",
    sequenceKey: "UNIT",
  });

  assert.equal(code, "UNIT-00003");
  assert.equal(queries.length, 1);
  assert.equal(queries[0].args.where.versionId, "v2222222-2222-4222-8222-222222222222");
  assert.equal(queries[0].args.where.companyId, "c1111111-1111-4111-8111-111111111111");
});

test("two draft versions may each allocate UNIT-00001 independently", async () => {
  const mkTx = (versionId) => ({
    orgStructureVersionPosition: {
      findMany: async (args) => {
        assert.equal(args.where.versionId, versionId);
        return [];
      },
    },
  });

  const codeA = await allocateDraftVersionCode(mkTx("version-a"), {
    companyId: "company-1",
    versionId: "version-a",
    sequenceKey: "POS",
  });
  const codeB = await allocateDraftVersionCode(mkTx("version-b"), {
    companyId: "company-1",
    versionId: "version-b",
    sequenceKey: "POS",
  });

  assert.equal(codeA, "POS-00001");
  assert.equal(codeB, "POS-00001");
});