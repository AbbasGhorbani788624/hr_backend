import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCompetencyLevel,
  deleteCompetencyLevel,
} from "../src/modules/competency-levels/competencyLevel.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const competencyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const levelId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const zeroDependencies = {
  jobCompetencies: 0,
  positionCompetencies: 0,
  companyCompetencies: 0,
  departmentCompetencies: 0,
  personCompetencies: 0,
  employeeCompetencies: 0,
  historyPrevious: 0,
  historyNew: 0,
  assessmentItemsExpected: 0,
  assessmentItemsAssessed: 0,
  plansCurrent: 0,
  plansTarget: 0,
  profileCompetencyEntries: 0,
};

const makeError = (message, properties) =>
  Object.assign(new Error(message), properties);

const makeFastify = ({ createError, deleteError }) => ({
  prisma: {
    competency: {
      findFirst: async () => ({ id: competencyId }),
    },
    competencyLevel: {
      create: async () => {
        throw createError;
      },
      findFirst: async () => ({
        id: levelId,
        competencyId,
        level: 1,
        title: "مبتدی",
        description: null,
        behavioralIndicators: null,
        _count: zeroDependencies,
      }),
      delete: async () => {
        throw deleteError;
      },
    },
  },
});

const createLevel = (fastify) =>
  createCompetencyLevel(fastify, companyId, competencyId, {
    level: 1,
    title: "مبتدی",
  });

const deleteLevel = (fastify) =>
  deleteCompetencyLevel(fastify, companyId, competencyId, levelId);

test("maps only the competency-level unique constraint to conflict", async () => {
  for (const target of [
    ["competency_id", "level"],
    "competency_levels_competency_id_level_key",
  ]) {
    const duplicate = makeError("duplicate", {
      code: "P2002",
      meta: { target },
    });

    await assert.rejects(createLevel(makeFastify({ createError: duplicate })), {
      statusCode: 409,
      code: "COMPETENCY_LEVEL_ALREADY_EXISTS",
    });
  }

  const unrelated = makeError("unrelated unique constraint", {
    code: "P2002",
    meta: { target: ["id"] },
  });
  await assert.rejects(
    createLevel(makeFastify({ createError: unrelated })),
    (error) => error === unrelated,
  );
});

test("maps only the competency foreign key on create to not found", async () => {
  const missingCompetency = makeError("missing competency", {
    code: "P2003",
    meta: { constraint: "competency_levels_competency_id_fkey" },
  });
  await assert.rejects(
    createLevel(makeFastify({ createError: missingCompetency })),
    { statusCode: 404, code: "COMPETENCY_NOT_FOUND" },
  );

  const unrelated = makeError("unrelated foreign key", {
    code: "P2003",
    meta: { constraint: "other_table_fkey" },
  });
  await assert.rejects(
    createLevel(makeFastify({ createError: unrelated })),
    (error) => error === unrelated,
  );
});

test("maps level-reference deletes to conflict and rethrows unrelated errors", async () => {
  const foreignKey = makeError("foreign key", {
    code: "P2003",
    meta: {
      constraint:
        "company_competencies_expected_level_id_competency_id_fkey",
    },
  });
  await assert.rejects(
    deleteLevel(makeFastify({ deleteError: foreignKey })),
    { statusCode: 409, code: "COMPETENCY_LEVEL_IN_USE" },
  );

  const restrictError = makeError(
    'PostgresError { code: "23001", message: "constraint "company_competencies_expected_level_id_competency_id_fkey" }',
    { name: "PrismaClientUnknownRequestError" },
  );
  await assert.rejects(
    deleteLevel(makeFastify({ deleteError: restrictError })),
    { statusCode: 409, code: "COMPETENCY_LEVEL_IN_USE" },
  );

  const unrelated = makeError("unrelated foreign key", {
    code: "P2003",
    meta: { constraint: "other_table_fkey" },
  });
  await assert.rejects(
    deleteLevel(makeFastify({ deleteError: unrelated })),
    (error) => error === unrelated,
  );
});
