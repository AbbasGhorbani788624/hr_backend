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
  _count: { select: { questions: true } },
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
  return rows.map(mapFormTemplate);
};

export const getFormTemplate = async (prisma, { companyId, templateId }) => {
  const row = await prisma.evaluationFormTemplate.findFirst({
    where: { id: templateId, companyId },
    include: templateInclude,
  });
  if (!row) {
    throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
  }
  return mapFormTemplate(row);
};

export const createFormTemplate = async (
  prisma,
  { companyId, body, userId },
) => {
  assertAdminFormRelationship(body.relationship);

  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.evaluationFormTemplate.create({
      data: {
        companyId,
        relationship: body.relationship,
        title: body.title?.trim() || "قالب ارزیابی",
        status: "DRAFT",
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

  return mapFormTemplate(row);
};

export const updateFormTemplateDraft = async (
  prisma,
  { companyId, templateId, body, userId },
) => {
  const current = await prisma.evaluationFormTemplate.findFirst({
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

  const data = {};
  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      throw createError("عنوان قالب الزامی است", 422, "INVALID_TEMPLATE_TITLE");
    }
    data.title = title;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.evaluationFormTemplate.update({
      where: { id: templateId },
      data,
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

  return mapFormTemplate(updated);
};

export const replaceFormTemplateQuestions = async (
  prisma,
  { companyId, templateId, questionsInput, userId },
) => {
  const current = await prisma.evaluationFormTemplate.findFirst({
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

  if (!Array.isArray(questionsInput)) {
    throw createError("لیست سؤالات نامعتبر است", 422, "INVALID_QUESTIONS_PAYLOAD");
  }

  const normalized = questionsInput.map((q, index) => normalizeQuestionInput(q, index));

  const updated = await prisma.$transaction(async (tx) => {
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

  return mapFormTemplate(updated);
};

const nextTemplateVersion = async (tx, companyId, relationship) => {
  const last = await tx.evaluationFormTemplate.findFirst({
    where: { companyId, relationship, version: { not: null } },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  return (last?.version ?? 0) + 1;
};

export const publishFormTemplate = async (
  prisma,
  { companyId, templateId, userId },
) => {
  const current = await prisma.evaluationFormTemplate.findFirst({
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

  const now = new Date();

  const published = await prisma.$transaction(async (tx) => {
    const existingPublished = await tx.evaluationFormTemplate.findFirst({
      where: {
        companyId,
        relationship: current.relationship,
        status: "PUBLISHED",
      },
    });

    if (existingPublished) {
      await tx.evaluationFormTemplate.update({
        where: { id: existingPublished.id },
        data: { status: "ARCHIVED", archivedAt: now },
      });
    }

    const version = await nextTemplateVersion(tx, companyId, current.relationship);

    const row = await tx.evaluationFormTemplate.update({
      where: { id: templateId },
      data: {
        status: "PUBLISHED",
        version,
        publishedAt: now,
        archivedAt: null,
      },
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

  return mapFormTemplate(published);
};

export const archiveFormTemplate = async (
  prisma,
  { companyId, templateId, userId },
) => {
  const current = await prisma.evaluationFormTemplate.findFirst({
    where: { id: templateId, companyId },
  });
  if (!current) {
    throw createError("قالب فرم یافت نشد", 404, "EVALUATION_FORM_TEMPLATE_NOT_FOUND");
  }
  if (current.status !== "PUBLISHED") {
    throw createError(
      "فقط قالب منتشرشده قابل آرشیو است",
      409,
      "FORM_TEMPLATE_NOT_PUBLISHED",
    );
  }

  const now = new Date();
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.evaluationFormTemplate.update({
      where: { id: templateId },
      data: { status: "ARCHIVED", archivedAt: now },
      include: templateInclude,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_FORM_TEMPLATE_ARCHIVED",
      entityType: "EVALUATION_FORM_TEMPLATE",
      entityId: templateId,
      newValues: { status: "ARCHIVED" },
    });

    return updated;
  });

  return mapFormTemplate(row);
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