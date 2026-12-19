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

const parseFormTemplateMap = (raw) =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};

export const resolvePublishedTemplateForRelationship = async (
  tx,
  { companyId, relationship, formTemplateByRelationship },
) => {
  const map = parseFormTemplateMap(formTemplateByRelationship);
  const mappedId = map[relationship];
  if (typeof mappedId === "string" && mappedId.length > 0) {
    const mapped = await tx.evaluationFormTemplate.findFirst({
      where: {
        id: mappedId,
        companyId,
        status: "PUBLISHED",
      },
      include: {
        questions: { orderBy: { sortOrder: "asc" } },
      },
    });
    if (mapped) {
      assertQuestionsPresent(mapped);
      return mapped;
    }
  }

  const legacy = await tx.evaluationFormTemplate.findFirst({
    where: { companyId, relationship, status: "PUBLISHED" },
    include: {
      questions: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (legacy) {
    assertQuestionsPresent(legacy);
    return legacy;
  }

  return null;
};

export const createFinalAdminSnapshotsForActivation = async (
  tx,
  { companyId, assignments, formTemplateByRelationship },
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
    const template = await resolvePublishedTemplateForRelationship(tx, {
      companyId,
      relationship,
      formTemplateByRelationship,
    });
    if (!template) {
      throw createError(
        `قالب فعال برای روش ${relationship} در این دوره انتخاب نشده است`,
        422,
        "PUBLISHED_TEMPLATE_REQUIRED",
        { relationship },
      );
    }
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
  formTemplateByRelationship = null,
) => {
  const unique = [...new Set(relationships.filter((r) => r && r !== "TOP_DOWN"))];
  const entries = await Promise.all(
    unique.map(async (relationship) => {
      const template = await resolvePublishedTemplateForRelationship(prisma, {
        companyId,
        relationship,
        formTemplateByRelationship,
      });
      const questionCount = template?.questions?.length ?? 0;
      const ready = Boolean(template && questionCount > 0);
      return [
        relationship,
        {
          ready,
          templateId: template?.id ?? null,
          templateTitle: template?.title ?? null,
          version: template?.version ?? null,
          questionCount,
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
