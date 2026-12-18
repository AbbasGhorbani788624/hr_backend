import { Prisma } from "@prisma/client";
import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import {
  ADMIN_FORM_RELATIONSHIPS,
  assertAdminFormRelationship,
  assertQuestionsReadyForPublish,
  normalizeQuestionInput,
} from "./evaluation-form-question.validation.js";
import { mapFormTemplate } from "./evaluation.serialization.js";

const templateInclude = {
  questions: { orderBy: { sortOrder: "asc" } },
  sourceTemplate: {
    select: { id: true, title: true, version: true },
  },
  _count: { select: { questions: true } },
};

const emptyTemplateUsage = () => ({
  isUsed: false,
  cycleCount: 0,
  assignmentCount: 0,
  completedAssignmentCount: 0,
  activeAssignmentCount: 0,
  closedAssignmentCount: 0,
});

const acquireRelationshipLock = async (tx, companyId, relationship) => {
  // pg_advisory_xact_lock returns void — must use $executeRaw, not $queryRaw
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`${companyId}:${relationship}`}, 0)
    )
  `;
};

const acquireTemplateLock = async (tx, companyId, templateId) => {
  await tx.$queryRaw`
    SELECT "id"
    FROM "evaluation_form_templates"
    WHERE "company_id" = ${companyId}::uuid
      AND "id" = ${templateId}::uuid
    FOR UPDATE
  `;
};

const nextTemplateVersion = async (tx, companyId, relationship) => {
  const last = await tx.evaluationFormTemplate.findFirst({
    where: { companyId, relationship, version: { not: null } },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  return (last?.version ?? 0) + 1;
};

const getTemplateUsageStats = async (prisma, companyId, templateIds) => {
  const statsByTemplate = new Map(
    templateIds.map((templateId) => [templateId, emptyTemplateUsage()]),
  );
  if (templateIds.length === 0) {
    return statsByTemplate;
  }

  const templateIdSql = Prisma.join(
    templateIds.map((templateId) => Prisma.sql`${templateId}::uuid`),
  );
  const rows = await prisma.$queryRaw`
    SELECT
      snapshot."template_id" AS "templateId",
      COUNT(DISTINCT assignment."cycle_id")::int AS "cycleCount",
      COUNT(DISTINCT assignment."id")::int AS "assignmentCount",
      (COUNT(DISTINCT assignment."id") FILTER (
        WHERE assignment."status" = 'COMPLETED'
      ))::int AS "completedAssignmentCount",
      (COUNT(DISTINCT assignment."id") FILTER (
        WHERE assignment."status" = 'ACTIVE'
      ))::int AS "activeAssignmentCount",
      (COUNT(DISTINCT assignment."id") FILTER (
        WHERE assignment."status" = 'CLOSED'
      ))::int AS "closedAssignmentCount"
    FROM "evaluation_form_snapshots" AS snapshot
    JOIN "evaluation_assignments" AS assignment
      ON assignment."id" = snapshot."assignment_id"
     AND assignment."company_id" = snapshot."company_id"
    WHERE snapshot."company_id" = ${companyId}::uuid
      AND snapshot."template_id" IN (${templateIdSql})
      AND snapshot."kind" = 'FINAL_EVALUATION'
    GROUP BY snapshot."template_id"
  `;

  for (const row of rows) {
    statsByTemplate.set(row.templateId, {
      isUsed: row.assignmentCount > 0,
      cycleCount: row.cycleCount,
      assignmentCount: row.assignmentCount,
      completedAssignmentCount: row.completedAssignmentCount,
      activeAssignmentCount: row.activeAssignmentCount,
      closedAssignmentCount: row.closedAssignmentCount,
    });
  }
  return statsByTemplate;
};

const mapTemplatesWithUsage = async (prisma, companyId, rows) => {
  const usageByTemplate = await getTemplateUsageStats(
    prisma,
    companyId,
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    ...mapFormTemplate(row),
    sourceTemplateId: row.sourceTemplateId ?? null,
    usage: usageByTemplate.get(row.id) ?? emptyTemplateUsage(),
  }));
};

const assertTemplateUnused = async (tx, companyId, templateId) => {
  const snapshotCount = await tx.evaluationFormSnapshot.count({
    where: { companyId, templateId },
  });
  if (snapshotCount > 0) {
    throw createError(
      "قالبی که در تخصیص ارزیابی استفاده شده قابل تغییر یا حذف نیست",
      409,
      "FORM_TEMPLATE_IN_USE",
      { snapshotCount },
    );
  }
};

export const listFormTemplates = async (
  prisma,
  { companyId, relationship, status },
) => {
  const rows = await prisma.evaluationFormTemplate.findMany({
    where: {
      companyId,
      ...(relationship ? { relationship } : {}),
      ...(status ? { status } : {}),
    },
    include: templateInclude,
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });
  return mapTemplatesWithUsage(prisma, companyId, rows);
};

export const getFormTemplate = async (prisma, { companyId, templateId }) => {
  const row = await prisma.evaluationFormTemplate.findFirst({
    where: { id: templateId, companyId },
    include: templateInclude,
  });
  if (!row) {
    throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
  }
  const [template] = await mapTemplatesWithUsage(prisma, companyId, [row]);
  return template;
};

export const createFormTemplate = async (
  prisma,
  { companyId, body, userId },
) => {
  assertAdminFormRelationship(body.relationship);

  const row = await prisma.$transaction(async (tx) => {
    await acquireRelationshipLock(tx, companyId, body.relationship);
    const version = await nextTemplateVersion(tx, companyId, body.relationship);
    const created = await tx.evaluationFormTemplate.create({
      data: {
        companyId,
        relationship: body.relationship,
        title: body.title?.trim() || "قالب ارزیابی",
        status: "DRAFT",
        version,
        createdById: userId,
      },
      include: templateInclude,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_FORM_TEMPLATE_CREATED",
      entityType: "EVALUATION_FORM_TEMPLATE",
      entityId: created.id,
      newValues: {
        relationship: created.relationship,
        title: created.title,
        status: created.status,
      },
    });

    return created;
  });

  const [template] = await mapTemplatesWithUsage(prisma, companyId, [row]);
  return template;
};

export const updateFormTemplateDraft = async (
  prisma,
  { companyId, templateId, body, userId },
) => {
  const data = {};
  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      throw createError("عنوان قالب الزامی است", 422, "INVALID_TEMPLATE_TITLE");
    }
    data.title = title;
  }

  const updated = await prisma.$transaction(async (tx) => {
    await acquireTemplateLock(tx, companyId, templateId);
    const current = await tx.evaluationFormTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!current) {
      throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
    }
    if (current.status !== "DRAFT") {
      throw createError(
        "فقط قالب پیش‌نویس قابل ویرایش است",
        409,
        "FORM_TEMPLATE_NOT_DRAFT",
      );
    }
    await assertTemplateUnused(tx, companyId, templateId);

    const result = await tx.evaluationFormTemplate.updateMany({
      where: { id: templateId, companyId, status: "DRAFT" },
      data,
    });
    if (result.count !== 1) {
      throw createError(
        "وضعیت قالب تغییر کرده است؛ فقط پیش‌نویس استفاده‌نشده قابل ویرایش است",
        409,
        "FORM_TEMPLATE_NOT_EDITABLE",
      );
    }
    const row = await tx.evaluationFormTemplate.findFirst({
      where: { id: templateId, companyId },
      include: templateInclude,
    });

    if (Object.keys(data).length > 0) {
      await writeAuditLog(tx, {
        companyId,
        userId,
        action: "EVALUATION_FORM_TEMPLATE_UPDATED",
        entityType: "EVALUATION_FORM_TEMPLATE",
        entityId: templateId,
        oldValues: { title: current.title },
        newValues: data,
      });
    }

    return row;
  });

  const [template] = await mapTemplatesWithUsage(prisma, companyId, [updated]);
  return template;
};

export const replaceFormTemplateQuestions = async (
  prisma,
  { companyId, templateId, questionsInput, userId },
) => {
  if (!Array.isArray(questionsInput)) {
    throw createError("لیست سؤالات نامعتبر است", 422, "INVALID_QUESTIONS_PAYLOAD");
  }

  const normalized = questionsInput.map((q, index) => normalizeQuestionInput(q, index));

  const updated = await prisma.$transaction(async (tx) => {
    await acquireTemplateLock(tx, companyId, templateId);
    const current = await tx.evaluationFormTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!current) {
      throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
    }
    if (current.status !== "DRAFT") {
      throw createError(
        "فقط سؤالات قالب پیش‌نویس قابل ویرایش است",
        409,
        "FORM_TEMPLATE_NOT_DRAFT",
      );
    }
    await assertTemplateUnused(tx, companyId, templateId);

    await tx.evaluationFormQuestion.deleteMany({
      where: { companyId, templateId },
    });

    if (normalized.length > 0) {
      await tx.evaluationFormQuestion.createMany({
        data: normalized.map((q) => ({
          companyId,
          templateId,
          sortOrder: q.sortOrder,
          questionType: q.questionType,
          prompt: q.prompt,
          required: q.required,
          config: q.config,
        })),
      });
    }

    const row = await tx.evaluationFormTemplate.findFirst({
      where: { id: templateId, companyId },
      include: templateInclude,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_FORM_TEMPLATE_QUESTIONS_UPDATED",
      entityType: "EVALUATION_FORM_TEMPLATE",
      entityId: templateId,
      newValues: { questionCount: normalized.length },
    });

    return row;
  });

  const [template] = await mapTemplatesWithUsage(prisma, companyId, [updated]);
  return template;
};

export const deleteDraftFormTemplate = async (
  prisma,
  { companyId, templateId, userId },
) =>
  prisma.$transaction(async (tx) => {
    await acquireTemplateLock(tx, companyId, templateId);
    const current = await tx.evaluationFormTemplate.findFirst({
      where: { id: templateId, companyId },
      select: {
        id: true,
        title: true,
        status: true,
        version: true,
        relationship: true,
      },
    });
    if (!current) {
      throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
    }
    await assertTemplateUnused(tx, companyId, templateId);
    if (current.status !== "DRAFT") {
      throw createError(
        "فقط پیش‌نویس استفاده‌نشده قابل حذف است؛ قالب منتشرشده را نمی‌توان حذف کرد",
        409,
        "FORM_TEMPLATE_NOT_DELETABLE",
      );
    }
    await acquireRelationshipLock(tx, companyId, current.relationship);

    const deleted = await tx.evaluationFormTemplate.deleteMany({
      where: {
        id: templateId,
        companyId,
        status: "DRAFT",
      },
    });
    if (deleted.count !== 1) {
      throw createError(
        "وضعیت قالب تغییر کرده است؛ حذف انجام نشد",
        409,
        "FORM_TEMPLATE_NOT_DELETABLE",
      );
    }

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_FORM_TEMPLATE_DELETED",
      entityType: "EVALUATION_FORM_TEMPLATE",
      entityId: templateId,
      oldValues: {
        title: current.title,
        status: current.status,
        version: current.version,
      },
    });

    return { id: templateId, deleted: true };
  });

export const createFormTemplateVersion = async (
  prisma,
  { companyId, templateId, userId },
) => {
  const sourceCandidate = await prisma.evaluationFormTemplate.findFirst({
    where: { id: templateId, companyId },
    select: { relationship: true },
  });
  if (!sourceCandidate) {
    throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
  }

  const row = await prisma.$transaction(async (tx) => {
    await acquireRelationshipLock(tx, companyId, sourceCandidate.relationship);
    await acquireTemplateLock(tx, companyId, templateId);
    const source = await tx.evaluationFormTemplate.findFirst({
      where: { id: templateId, companyId },
      include: { questions: { orderBy: { sortOrder: "asc" } } },
    });
    if (!source) {
      throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
    }
    const version = await nextTemplateVersion(tx, companyId, source.relationship);
    const created = await tx.evaluationFormTemplate.create({
      data: {
        companyId,
        relationship: source.relationship,
        title: source.title,
        status: "DRAFT",
        version,
        sourceTemplateId: source.id,
        createdById: userId,
      },
    });

    if (source.questions.length > 0) {
      await tx.evaluationFormQuestion.createMany({
        data: source.questions.map((question) => ({
          companyId,
          templateId: created.id,
          sortOrder: question.sortOrder,
          questionType: question.questionType,
          prompt: question.prompt,
          required: question.required,
          config: question.config,
        })),
      });
    }

    const versioned = await tx.evaluationFormTemplate.findFirst({
      where: { id: created.id, companyId },
      include: templateInclude,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_FORM_TEMPLATE_VERSION_CREATED",
      entityType: "EVALUATION_FORM_TEMPLATE",
      entityId: created.id,
      newValues: {
        sourceTemplateId: source.id,
        version,
        questionCount: source.questions.length,
      },
    });
    return versioned;
  });

  const [template] = await mapTemplatesWithUsage(prisma, companyId, [row]);
  return template;
};

export const publishFormTemplate = async (
  prisma,
  { companyId, templateId, userId },
) => {
  const candidate = await prisma.evaluationFormTemplate.findFirst({
    where: { id: templateId, companyId },
    select: { relationship: true },
  });
  if (!candidate) {
    throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
  }
  const now = new Date();

  try {
    const published = await prisma.$transaction(async (tx) => {
      await acquireRelationshipLock(tx, companyId, candidate.relationship);
      await acquireTemplateLock(tx, companyId, templateId);
      const current = await tx.evaluationFormTemplate.findFirst({
        where: { id: templateId, companyId },
        include: { questions: { orderBy: { sortOrder: "asc" } } },
      });
      if (!current) {
        throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
      }
      if (current.status !== "DRAFT") {
        throw createError(
          "فقط قالب پیش‌نویس قابل انتشار است",
          409,
          "FORM_TEMPLATE_NOT_DRAFT",
        );
      }
      assertQuestionsReadyForPublish(current.questions);

      const existingPublished = await tx.evaluationFormTemplate.findFirst({
        where: {
          companyId,
          relationship: current.relationship,
          status: "PUBLISHED",
        },
      });

      if (existingPublished) {
        const demoted = await tx.evaluationFormTemplate.updateMany({
          where: {
            id: existingPublished.id,
            companyId,
            status: "PUBLISHED",
          },
          data: { status: "DRAFT" },
        });
        if (demoted.count !== 1) {
          throw createError(
            "وضعیت قالب منتشرشدهٔ قبلی تغییر کرده است؛ انتشار انجام نشد",
            409,
            "FORM_TEMPLATE_PUBLISH_CONFLICT",
          );
        }
        await writeAuditLog(tx, {
          companyId,
          userId,
          action: "EVALUATION_FORM_TEMPLATE_UPDATED",
          entityType: "EVALUATION_FORM_TEMPLATE",
          entityId: existingPublished.id,
          newValues: {
            status: "DRAFT",
            supersededByTemplateId: templateId,
          },
        });
      }

      const version =
        current.version ??
        (await nextTemplateVersion(tx, companyId, current.relationship));
      const updated = await tx.evaluationFormTemplate.updateMany({
        where: { id: templateId, companyId, status: "DRAFT" },
        data: {
          status: "PUBLISHED",
          version,
          publishedAt: now,
        },
      });
      if (updated.count !== 1) {
        throw createError(
          "وضعیت قالب تغییر کرده است؛ انتشار انجام نشد",
          409,
          "FORM_TEMPLATE_NOT_DRAFT",
        );
      }
      const row = await tx.evaluationFormTemplate.findFirst({
        where: { id: templateId, companyId },
        include: templateInclude,
      });

      await writeAuditLog(tx, {
        companyId,
        userId,
        action: "EVALUATION_FORM_TEMPLATE_PUBLISHED",
        entityType: "EVALUATION_FORM_TEMPLATE",
        entityId: templateId,
        newValues: {
          relationship: row.relationship,
          version,
          questionCount: row.questions.length,
        },
      });
      return row;
    });

    const [template] = await mapTemplatesWithUsage(prisma, companyId, [published]);
    return template;
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "نسخهٔ دیگری از این رابطه هم‌زمان منتشر شد؛ فهرست را تازه‌سازی کنید",
        409,
        "FORM_TEMPLATE_PUBLISH_CONFLICT",
      );
    }
    throw error;
  }
};

export const getFormTemplateUsage = async (
  prisma,
  { companyId, templateId },
) => {
  const template = await prisma.evaluationFormTemplate.findFirst({
    where: { id: templateId, companyId },
    select: { id: true },
  });
  if (!template) {
    throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
  }
  const usageByTemplate = await getTemplateUsageStats(prisma, companyId, [
    templateId,
  ]);
  return usageByTemplate.get(templateId) ?? emptyTemplateUsage();
};

export const listPublishedTemplatesSummary = async (prisma, companyId) => {
  const rows = await prisma.evaluationFormTemplate.findMany({
    where: { companyId, status: "PUBLISHED" },
    include: { _count: { select: { questions: true } } },
  });

  const byRelationship = Object.fromEntries(
    ADMIN_FORM_RELATIONSHIPS.map((r) => [
      r,
      { published: false, templateId: null, version: null, questionCount: 0 },
    ]),
  );

  for (const row of rows) {
    byRelationship[row.relationship] = {
      published: true,
      templateId: row.id,
      version: row.version,
      questionCount: row._count.questions,
    };
  }

  return byRelationship;
};