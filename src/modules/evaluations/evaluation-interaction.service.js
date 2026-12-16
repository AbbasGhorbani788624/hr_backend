import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { assertAssignmentDuringPhaseOpen } from "./evaluation-during-phase.js";
import { formalizeInteractionTextWithAi } from "./evaluation-interaction-ai.service.js";
import { mapInteractionForViewer } from "./evaluation-interaction.serialization.js";
import {
  assertActorIsEvaluateeOrEvaluator,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";
import { resolveAssignmentParticipantRole } from "./evaluation-participant-role.js";

export const listInteractionsForAssignment = async (
  prisma,
  { companyId, assignmentId, userId },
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
  const viewerRole = resolveAssignmentParticipantRole(assignment, actorEmployeeId);

  const rows = await prisma.evaluationInteraction.findMany({
    where: { companyId, assignmentId },
    orderBy: { createdAt: "asc" },
  });

  return {
    viewerRole,
    duringPhaseOpen: assignment.currentPhase === "DURING",
    items: rows.map((row) => mapInteractionForViewer(row, viewerRole)),
  };
};

export const createInteraction = async (
  prisma,
  { companyId, assignmentId, userId, rawContent, env, fetchImpl },
) => {
  const raw = typeof rawContent === "string" ? rawContent.trim() : "";
  if (!raw || raw.length < 3) {
    throw createError("متن یادداشت خیلی کوتاه است", 422, "RAW_CONTENT_REQUIRED");
  }
  if (raw.length > 8000) {
    throw createError("متن یادداشت بیش از حد مجاز است", 422, "RAW_CONTENT_TOO_LONG");
  }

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

  const formalized = await formalizeInteractionTextWithAi(prisma, {
    companyId,
    assignmentId,
    participantRole,
    rawContent: raw,
    userId,
    env,
    fetchImpl,
  });

  const row = await prisma.$transaction(async (tx) => {
    const interaction = await tx.evaluationInteraction.create({
      data: {
        companyId,
        assignmentId,
        participantRole,
        authorEmployeeId: actorEmployeeId,
        rawContent: raw,
        processedContent: formalized.processedContent,
        publishedContent: formalized.publishedContent,
        aiRunId: formalized.aiRunId,
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_INTERACTION_CREATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { interactionId: interaction.id, participantRole },
    });

    return interaction;
  });

  return mapInteractionForViewer(row, participantRole);
};