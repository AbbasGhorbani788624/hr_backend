import assert from "node:assert/strict";
import test from "node:test";
import {
  createFormTemplate,
  deleteDraftFormTemplate,
  getFormTemplateUsage,
  publishFormTemplate,
} from "../src/modules/evaluations/evaluation-form-template.service.js";

function createTransactionPrisma(tx) {
  return {
    $transaction: (callback) => callback(tx),
  };
}

function createTemplateState(overrides = {}) {
  const template = {
    id: "template-1",
    companyId: "company-1",
    title: "فرم همکار",
    relationship: "PEER",
    status: "PUBLISHED",
    version: 1,
    questions: [],
    ...overrides,
  };
  const events = [];
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    evaluationFormTemplate: {
      findFirst: async ({ where }) => {
        if (where.companyId && where.companyId !== template.companyId) {
          return null;
        }
        if (where.id && where.id !== template.id) {
          if (where.status === "PUBLISHED") {
            return null;
          }
          if (where.relationship === template.relationship && where.version) {
            return { version: template.version };
          }
          return null;
        }
        return template;
      },
      create: async ({ data }) => {
        const created = { id: `created-${Date.now()}`, ...data, questions: [] };
        events.push(["create", created]);
        return created;
      },
      deleteMany: async ({ where }) => {
        events.push(["delete", where]);
        return { count: 1 };
      },
      updateMany: async ({ where, data }) => {
        events.push(["updateMany", where, data]);
        if (where.id === template.id || !where.id) {
          Object.assign(template, data);
        }
        return { count: 1 };
      },
    },
    evaluationFormQuestion: {
      createMany: async ({ data }) => {
        events.push(["questions", data]);
        return { count: data.length };
      },
    },
    evaluationFormSnapshot: {
      count: async () => 0,
    },
    auditLog: {
      create: async ({ data }) => {
        events.push(["audit", data.action, data.newValues]);
        return data;
      },
    },
  };
  return { events, template, tx };
}

test("1–2: creates published-ready template", async () => {
  const events = [];
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    evaluationFormTemplate: {
      findFirst: async ({ where }) => {
        if (where?.relationship) {
          return null;
        }
        return null;
      },
      create: async ({ data }) => {
        const row = {
          id: "t-new",
          ...data,
          questions: [],
          _count: { questions: 0 },
        };
        events.push(row);
        return row;
      },
    },
    auditLog: { create: async ({ data }) => data },
  };
  const prisma = {
    ...createTransactionPrisma(tx),
    $queryRaw: async () => [],
  };

  const row = await createFormTemplate(prisma, {
    companyId: "company-1",
    body: { relationship: "PEER", title: "جدید" },
    userId: "user-1",
  });

  assert.equal(row.status, "PUBLISHED");
  assert.ok(row.publishedAt);
});

test("3: publishes DRAFT template", async () => {
  const { template, tx } = createTemplateState({
    questions: [
      {
        sortOrder: 1,
        questionType: "TEXT",
        prompt: "سؤال",
        required: true,
        config: {},
      },
    ],
  });
  template.findFirstInclude = true;
  const prisma = {
    evaluationFormTemplate: {
      findFirst: async ({ where, include }) => {
        if (where.id === template.id) {
          return include ? template : { relationship: template.relationship };
        }
        if (where.status === "PUBLISHED") {
          return null;
        }
        return null;
      },
    },
    $transaction: async (cb) => cb(tx),
    $queryRaw: async () => [],
  };

  const published = await publishFormTemplate(prisma, {
    companyId: "company-1",
    templateId: template.id,
    userId: "user-1",
  });

  assert.equal(published.status, "PUBLISHED");
});

test("6: deletes unused form", async () => {
  const { events, tx } = createTemplateState();
  const result = await deleteDraftFormTemplate(createTransactionPrisma(tx), {
    companyId: "company-1",
    templateId: "template-1",
    userId: "user-1",
  });
  assert.deepEqual(result, { id: "template-1", deleted: true });
  assert.ok(events.some(([event]) => event === "delete"));
});

test("7: rejects deleting DRAFT referenced by snapshot", async () => {
  const { tx } = createTemplateState();
  tx.evaluationFormSnapshot.count = async () => 1;

  await assert.rejects(
    deleteDraftFormTemplate(createTransactionPrisma(tx), {
      companyId: "company-1",
      templateId: "template-1",
      userId: "user-1",
    }),
    (error) => error.code === "FORM_TEMPLATE_IN_USE",
  );
});

test("usage stats detect assignments (snapshots preserved)", async () => {
  const prisma = {
    evaluationFormTemplate: {
      findFirst: async () => ({ id: "template-1" }),
    },
    $queryRaw: async () => [
      {
        templateId: "template-1",
        cycleCount: 1,
        assignmentCount: 2,
        completedAssignmentCount: 0,
        activeAssignmentCount: 2,
        closedAssignmentCount: 0,
      },
    ],
  };

  const usage = await getFormTemplateUsage(prisma, {
    companyId: "company-1",
    templateId: "template-1",
  });

  assert.equal(usage.isUsed, true);
  assert.equal(usage.assignmentCount, 2);
});