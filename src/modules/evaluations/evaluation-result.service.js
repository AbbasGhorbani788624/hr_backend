import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { loadAssignmentForParticipation } from "./evaluation-participation.authorization.js";
import { mapEvaluationResult } from "./evaluation.serialization.js";
import { notifyEvaluateeForPublishedResult } from "./evaluation-participant-notify.service.js";
import { markAssignmentCompletedAfterFinalResultPublished } from "./evaluation-final-publish-completion.service.js";

const normalizeStringList = (value) => {
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === "string"
          ? item.trim()
          : typeof item === "number"
            ? String(item)
            : "",
      )
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    if (value.includes("\n")) {
      return value
        .split(/\n+/)
        .map((line) => line.replace(/^[-•*\d.)]+\s*/, "").trim())
        .filter(Boolean);
    }
    return [value.trim()];
  }
  return [];
};

const buildPublishedSnapshot = (draftSnapshot, assignment) => {
  const synthesis = draftSnapshot?.synthesis?.report ?? {};
  return {
    version: 1,
    relationship: assignment.relationship,
    title: synthesis.title ?? "نتیجه ارزیابی دوره",
    executiveSummary: synthesis.executiveSummary ?? synthesis.summary ?? "",
    strengths: normalizeStringList(synthesis.strengths),
    developmentAreas: normalizeStringList(synthesis.developmentAreas),
    goalAlignmentNarrative: synthesis.goalAlignmentNarrative ?? "",
    overallNarrative: synthesis.overallNarrative ?? "",
    reviewHighlights: synthesis.reviewHighlights ?? {},
  };
};

export const upsertDraftEvaluationResult = async (
  prisma,
  { companyId, assignmentId, draftSnapshot, synthesisAiRunId, userId },
) => {
  const existing = await prisma.evaluationResult.findFirst({
    where: { companyId, assignmentId },
  });

  if (existing?.status === "PUBLISHED") {
    throw createError("نتیجه منتشر شده و قابل بازنویسی خودکار نیست", 409, "RESULT_ALREADY_PUBLISHED");
  }

  if (existing) {
    return prisma.evaluationResult.update({
      where: { id: existing.id },
      data: {
        draftSnapshot,
        synthesisAiRunId,
      },
    });
  }

  return prisma.evaluationResult.create({
    data: {
      companyId,
      assignmentId,
      status: "DRAFT",
      draftSnapshot,
      synthesisAiRunId,
    },
  });
};

export const getEvaluationResultForAssignment = async (
  prisma,
  { companyId, assignmentId },
) => {
  const row = await prisma.evaluationResult.findFirst({
    where: { companyId, assignmentId },
    include: {
      synthesisAiRun: { select: { id: true, status: true, kind: true } },
    },
  });
  if (!row) {
    return null;
  }
  return mapEvaluationResult(row);
};

export const publishEvaluationResult = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });

  const row = await prisma.evaluationResult.findFirst({
    where: { companyId, assignmentId },
  });
  if (!row) {
    throw createError("نتیجه تحلیل یافت نشد", 404, "EVALUATION_RESULT_NOT_FOUND");
  }
  if (row.status === "PUBLISHED") {
    throw createError("قبلاً منتشر شده است", 409, "EVALUATION_RESULT_ALREADY_PUBLISHED");
  }
  if (!row.draftSnapshot?.synthesis?.report) {
    throw createError("گزارش جمع‌بندی آماده نیست", 409, "EVALUATION_SYNTHESIS_MISSING");
  }

  const publishedSnapshot = buildPublishedSnapshot(row.draftSnapshot, assignment);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.evaluationResult.update({
      where: { id: row.id },
      data: {
        status: "PUBLISHED",
        publishedSnapshot,
        publishedAt: now,
        publishedById: userId,
      },
      include: {
        synthesisAiRun: { select: { id: true, status: true, kind: true } },
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_RESULT_PUBLISHED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { resultId: row.id, publishedAt: now.toISOString() },
    });

    await notifyEvaluateeForPublishedResult(tx, {
      companyId,
      assignmentId,
      cycleName: assignment.cycle?.name ?? null,
      evaluateeEmployeeId: assignment.evaluateeEmployeeId,
    });

    return result;
  });

  await markAssignmentCompletedAfterFinalResultPublished(prisma, {
    companyId,
    assignmentId,
    userId,
    assignment,
  });

  return mapEvaluationResult(updated);
};

export const mapEvaluationResultForViewer = (result, view) => {
  if (!result || view === "pending") {
    return null;
  }
  if (view === "published") {
    return {
      id: result.id,
      assignmentId: result.assignmentId,
      status: result.status,
      publishedAt: result.publishedAt,
      publishedSnapshot: result.publishedSnapshot ?? null,
    };
  }
  return result;
};