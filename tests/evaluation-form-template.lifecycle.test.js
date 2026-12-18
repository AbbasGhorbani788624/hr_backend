import assert from "node:assert/strict";
import test from "node:test";
import {
  createFormTemplate,
  createFormTemplateVersion,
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
    status: "DRAFT",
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

test("1–2: creates DRAFT template", async () => {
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

  assert.equal(row.status, "DRAFT");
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

test("4–5: creates new DRAFT version from PUBLISHED without mutating source", async () => {
  const source = {
    id: "source-1",
    companyId: "company-1",
    relationship: "PEER",
    title: "فرم",
    status: "PUBLISHED",
    version: 2,
    questions: [
      {
        sortOrder: 1,
        questionType: "TEXT",
        prompt: "همکاری",
        required: true,
        config: {},
      },
    ],
  };
  let createdTemplate;
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    evaluationFormTemplate: {
      findFirst: async ({ where, include }) => {
        if (where.id === source.id) {
          return include ? source : source;
        }
        if (where.id === "version-3") {
          return { ...createdTemplate, questions: [] };
        }
        if (where.relationship === "PEER") {
          return { version: 2 };
        }
        return null;
      },
      create: async ({ data }) => {
        createdTemplate = { id: "version-3", ...data };
        return createdTemplate;
      },
    },
    evaluationFormQuestion: {
      createMany: async ({ data }) => data,
    },
    auditLog: { create: async ({ data }) => data },
  };
  const prisma = {
    ...createTransactionPrisma(tx),
    evaluationFormTemplate: {
      findFirst: async ({ where }) =>
        where.id === source.id ? { relationship: source.relationship } : null,
    },
    $queryRaw: async () => [],
  };

  const version = await createFormTemplateVersion(prisma, {
    companyId: "company-1",
    templateId: source.id,
    userId: "user-1",
  });

  assert.equal(version.status, "DRAFT");
  assert.equal(version.version, 3);
  assert.equal(source.status, "PUBLISHED");
});

test("creates new DRAFT version from an existing DRAFT", async () => {
  const source = {
    id: "draft-src",
    companyId: "company-1",
    relationship: "BOTTOM_UP",
    title: "پیش‌نویس",
    status: "DRAFT",
    version: 4,
    questions: [],
  };
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    evaluationFormTemplate: {
      findFirst: async ({ where }) => {
        if (where.id === source.id) {
          return source;
        }
        if (where.relationship === "BOTTOM_UP") {
          return { version: 4 };
        }
        return { ...source, id: "draft-v5", status: "DRAFT", version: 5 };
      },
      create: async ({ data }) => ({ id: "draft-v5", ...data }),
    },
    evaluationFormQuestion: { createMany: async () => ({ count: 0 }) },
    auditLog: { create: async ({ data }) => data },
  };
  const prisma = {
    ...createTransactionPrisma(tx),
    evaluationFormTemplate: {
      findFirst: async () => ({ relationship: "BOTTOM_UP" }),
    },
    $queryRaw: async () => [],
  };

  const created = await createFormTemplateVersion(prisma, {
    companyId: "company-1",
    templateId: source.id,
    userId: "user-1",
  });

  assert.equal(created.status, "DRAFT");
  assert.equal(source.status, "DRAFT");
});

test("4: publish demotes prior PUBLISHED to DRAFT (not ARCHIVED)", async () => {
  const events = [];
  const current = {
    id: "draft-1",
    companyId: "company-1",
    relationship: "PEER",
    status: "DRAFT",
    version: 2,
    questions: [
      {
        sortOrder: 1,
        questionType: "TEXT",
        prompt: "بازخورد",
        required: true,
        config: {},
      },
    ],
  };
  const previous = {
    id: "published-1",
    companyId: "company-1",
    relationship: "PEER",
    status: "PUBLISHED",
  };
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    evaluationFormTemplate: {
      findFirst: async ({ where, include }) => {
        if (where.id === current.id) {
          return include ? current : current;
        }
        if (where.status === "PUBLISHED") {
          return previous;
        }
        return null;
      },
      updateMany: async ({ where, data }) => {
        if (where.id === current.id) {
          events.push(["publish", data.status]);
          Object.assign(current, data);
        } else {
          events.push(["demote", where.id, data.status]);
          Object.assign(previous, data);
        }
        return { count: 1 };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        events.push(["audit", data.action, data.newValues?.status]);
        return data;
      },
    },
  };
  const prisma = {
    evaluationFormTemplate: {
      findFirst: async ({ where }) =>
        where.id === current.id ? { relationship: current.relationship } : null,
    },
    $transaction: async (callback) => callback(tx),
    $queryRaw: async () => [],
  };

  await publishFormTemplate(prisma, {
    companyId: "company-1",
    templateId: current.id,
    userId: "user-1",
  });

  assert.equal(previous.status, "DRAFT");
  assert.equal(current.status, "PUBLISHED");
  assert.ok(events.some((e) => e[0] === "demote" && e[2] === "DRAFT"));
  assert.ok(!events.some((e) => e.includes("ARCHIVED")));
});

test("6: deletes unused DRAFT", async () => {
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

test("8: rejects deleting PUBLISHED template", async () => {
  const { tx, template } = createTemplateState({ status: "PUBLISHED" });

  await assert.rejects(
    deleteDraftFormTemplate(createTransactionPrisma(tx), {
      companyId: "company-1",
      templateId: template.id,
      userId: "user-1",
    }),
    (error) => error.code === "FORM_TEMPLATE_NOT_DELETABLE",
  );
});

test("9: concurrent publish surfaces business conflict on unique version", async () => {
  const prisma = {
    evaluationFormTemplate: {
      findFirst: async () => ({ relationship: "PEER" }),
    },
    $transaction: async () => {
      throw Object.assign(new Error("unique conflict"), { code: "P2002" });
    },
  };

  await assert.rejects(
    publishFormTemplate(prisma, {
      companyId: "company-1",
      templateId: "draft-1",
      userId: "user-1",
    }),
    (error) => error.code === "FORM_TEMPLATE_PUBLISH_CONFLICT",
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