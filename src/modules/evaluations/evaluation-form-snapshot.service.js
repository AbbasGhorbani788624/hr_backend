import { createError } from "../../errors/error.js";

export const buildFrozenFormSchemaFromTemplate = (template, questions) => ({
  templateId: template.id,
  templateVersion: template.version,
  relationship: template.relationship,
  title: template.title,
  publishedAt: template.publishedAt?.toISOString?.() ?? template.publishedAt ?? null,
  questions: questions
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((q) => ({
      id: q.id,
      sortOrder: q.sortOrder,
      questionType: q.questionType,
      prompt: q.prompt,
      required: q.required,
      config: q.config ?? {},
    })),
});

export const createFinalAdminSnapshotsForActivation = async (
  tx,
  { companyId, assignments },
) => {
  const nonTopDown = assignments.filter(
    (row) => row.relationship && row.relationship !== "TOP_DOWN",
  );
  if (nonTopDown.length === 0) {
    return [];
  }

  const relationships = [...new Set(nonTopDown.map((row) => row.relationship))];
  const templateByRelationship = new Map();

  for (const relationship of relationships) {
    const template = await tx.evaluationFormTemplate.findFirst({
      where: { companyId, relationship, status: "PUBLISHED" },
      include: {
        questions: { orderBy: { sortOrder: "asc" } },
      },
    });
    if (!template) {
      throw createError(
        `قالب منتشرشده برای رابطه ${relationship} یافت نشد`,
        422,
        "PUBLISHED_TEMPLATE_REQUIRED",
        { relationship },
      );
    }
    assertQuestionsPresent(template);
    templateByRelationship.set(relationship, template);
  }

  const created = [];

  for (const assignment of nonTopDown) {
    const template = templateByRelationship.get(assignment.relationship);
    const schema = buildFrozenFormSchemaFromTemplate(template, template.questions);

    const snapshot = await tx.evaluationFormSnapshot.create({
      data: {
        companyId,
        assignmentId: assignment.id,
        kind: "FINAL_EVALUATION",
        formSource: "ADMIN_DEFINED",
        templateId: template.id,
        templateVersion: template.version,
        schema,
      },
    });
    created.push(snapshot);
  }

  return created;
};

const assertQuestionsPresent = (template) => {
  if (!template.questions?.length) {
    throw createError(
      `قالب منتشرشده ${template.relationship} بدون سؤال است`,
      422,
      "PUBLISHED_TEMPLATE_INVALID",
    );
  }
};

/** Readiness map for activation UI / checklist API. */
export const buildTemplateReadinessForRelationships = async (
  prisma,
  companyId,
  relationships,
) => {
  const unique = [...new Set(relationships.filter((r) => r && r !== "TOP_DOWN"))];
  const entries = await Promise.all(
    unique.map(async (relationship) => {
      const template = await prisma.evaluationFormTemplate.findFirst({
        where: { companyId, relationship, status: "PUBLISHED" },
        include: { _count: { select: { questions: true } } },
      });
      const ready = Boolean(template && template._count.questions > 0);
      return [
        relationship,
        {
          ready,
          templateId: template?.id ?? null,
          version: template?.version ?? null,
          questionCount: template?._count?.questions ?? 0,
        },
      ];
    }),
  );

  const templatesByRelationship = Object.fromEntries(entries);
  const canActivate =
    unique.length === 0 || unique.every((r) => templatesByRelationship[r]?.ready);

  return {
    requiredRelationships: unique,
    templatesByRelationship,
    canActivate,
  };
};
