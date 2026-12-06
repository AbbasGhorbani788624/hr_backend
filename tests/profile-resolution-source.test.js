import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProfilesEffectiveOnDate } from "../src/modules/profile-resolution/profile-resolution.shared.js";

test("effective profile lookup filters each content source independently", async () => {
  const queries = [];
  const prisma = {
    entityProfile: {
      findMany: async (query) => {
        queries.push(query);
        return [];
      },
    },
  };
  const descriptors = [
    {
      scope: "JOB",
      ownerId: "job-1",
      where: {
        companyId: "company-1",
        scope: "JOB",
        jobId: "job-1",
        contentSource: "MANAGER",
      },
    },
  ];

  await loadProfilesEffectiveOnDate(prisma, descriptors, "2026-01-01", "MANAGER");
  await loadProfilesEffectiveOnDate(prisma, descriptors, "2026-01-01", "AI");

  assert.equal(queries[0].where.OR[0].contentSource, "MANAGER");
  assert.equal(queries[1].where.OR[0].contentSource, "AI");
});
