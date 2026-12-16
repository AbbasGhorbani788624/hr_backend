import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { assertAssignmentDuringPhaseOpen } from "./evaluation-during-phase.js";
import {
  assertActorIsEvaluateeOrEvaluator,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";
import {
  participantRoleToEvidenceSource,
  resolveAssignmentParticipantRole,
} from "./evaluation-participant-role.js";
import { mapEvidence } from "./evaluation.serialization.js";

const evidenceCategories = new Set([
  "ACTIVITY",
  "ACHIEVEMENT",
  "OBSERVATION",
  "OTHER",
]);

const assertEvidencePayload = ({ title, description, fileId }) => {
  const t = typeof title === "string" ? title.trim() : "";
  if (!t) {
    throw createError("عنوان شاهد الزامی است", 422, "EVIDENCE_TITLE_REQUIRED");
  }
  const desc = typeof description === "string" ? description.trim() : "";
  if (!desc && !fileId) {
    throw createError(
      "حداقل شرح یا فایل پیوست لازم است",
      422,
      "EVIDENCE_BODY_REQUIRED",
    );
  }
  return { title: t, description: desc || null, fileId: fileId ?? null };
};

export const listEvidenceForAssignment = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await assertActorIsEvaluateeOrEvaluator(prisma, userId, companyId, assignment);

  const rows = await prisma.evaluationEvidence.findMany({
    where: { companyId, assignmentId },
    include: {
      file: { select: { id: true, fileName: true, mimeType: true, fileSize: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map(mapEvidence);
};

export const createEvidence = async (
  prisma,
  { companyId, assignmentId, userId, payload },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  const { actorEmployeeId } = await assertActorIsEvaluateeOrEvaluator(
    prisma,
    userId,
    companyId,
    assignment,
  );
  assertAssignmentDuringPhaseOpen(assignment);

  const participantRole = resolveAssignmentParticipantRole(assignment, actorEmployeeId);
  const source = participantRoleToEvidenceSource(participantRole);

  const { title, description, fileId } = assertEvidencePayload(payload);
  const category = evidenceCategories.has(payload?.category)
    ? payload.category
    : "OTHER";

  if (fileId) {
    const file = await prisma.file.findFirst({
      where: { id: fileId, companyId },
      select: { id: true },
    });
    if (!file) {
      throw createError("فایل پیوست معتبر نیست", 422, "INVALID_FILE");
    }
  }

  const row = await prisma.$transaction(async (tx) => {
    const evidence = await tx.evaluationEvidence.create({
      data: {
        companyId,
        assignmentId,
        source,
        category,
        title,
        description,
        fileId,
        authorEmployeeId: actorEmployeeId,
      },
      include: {
        file: { select: { id: true, fileName: true, mimeType: true, fileSize: true } },
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_EVIDENCE_CREATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { evidenceId: evidence.id, category },
    });

    return evidence;
  });

  return mapEvidence(row);
};

export const updateEvidence = async (
  prisma,
  { companyId, assignmentId, evidenceId, userId, payload },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  const { actorEmployeeId } = await assertActorIsEvaluateeOrEvaluator(
    prisma,
    userId,
    companyId,
    assignment,
  );
  assertAssignmentDuringPhaseOpen(assignment);

  const current = await prisma.evaluationEvidence.findFirst({
    where: { id: evidenceId, companyId, assignmentId },
  });
  if (!current) {
    throw createError("شاهد یافت نشد", 404, "EVALUATION_EVIDENCE_NOT_FOUND");
  }
  if (current.authorEmployeeId !== actorEmployeeId) {
    throw createError("فقط نویسنده می‌تواند ویرایش کند", 403, "EVIDENCE_AUTHOR_REQUIRED");
  }

  const data = {};
  if (payload.title !== undefined) {
    data.title = assertEvidencePayload({
      title: payload.title,
      description: payload.description ?? current.description,
      fileId: payload.fileId !== undefined ? payload.fileId : current.fileId,
    }).title;
  }
  if (payload.description !== undefined) {
    data.description =
      typeof payload.description === "string" ? payload.description.trim() : null;
  }
  if (payload.category !== undefined && evidenceCategories.has(payload.category)) {
    data.category = payload.category;
  }
  if (payload.fileId !== undefined) {
    if (payload.fileId) {
      const file = await prisma.file.findFirst({
        where: { id: payload.fileId, companyId },
        select: { id: true },
      });
      if (!file) {
        throw createError("فایل پیوست معتبر نیست", 422, "INVALID_FILE");
      }
    }
    data.fileId = payload.fileId;
  }

  const mergedDesc =
    data.description !== undefined ? data.description : current.description;
  const mergedFile = data.fileId !== undefined ? data.fileId : current.fileId;
  if (!mergedDesc && !mergedFile) {
    throw createError(
      "حداقل شرح یا فایل پیوست لازم است",
      422,
      "EVIDENCE_BODY_REQUIRED",
    );
  }

  const updated = await prisma.evaluationEvidence.update({
    where: { id: evidenceId },
    data,
    include: {
      file: { select: { id: true, fileName: true, mimeType: true, fileSize: true } },
    },
  });

  return mapEvidence(updated);
};