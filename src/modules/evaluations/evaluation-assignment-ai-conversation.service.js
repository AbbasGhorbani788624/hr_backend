import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { ChatServiceError } from "../ai-core/generative-ui-engine.service.js";
import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { isDuringPhaseOpen } from "./evaluation-during-phase.js";
import { isFinalPhaseOpenForAi } from "./evaluation-final-phase.js";

const getActorEmployeeId = async (tx, userId, companyId) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: {
          employee: { select: { id: true, companyId: true } },
        },
      },
    },
  });
  const employee = user?.person?.employee ?? null;
  if (!employee || employee.companyId !== companyId) {
    return null;
  }
  return employee.id;
};

export const SHARED_ASSIGNMENT_AI_PURPOSE = "EVALUATION_ASSIGNMENT_SHARED_AI";
const LEGACY_EVALUATEE_PURPOSE = "EVALUATION_SELF_ASSESSMENT_EVALUATEE";

export const SELF_ASSESSMENT_FORM_REQUEST_PREFIX = "[SELF_ASSESSMENT_FORM]";
export const FINAL_FORM_REQUEST_PREFIX = "[FINAL_EVALUATION_FORM]";

const employeeNameSelect = {
  id: true,
  person: { select: { firstName: true, lastName: true } },
};

export const formatEmployeeDisplayName = (employee) => {
  if (!employee) return null;
  const name = `${employee.person?.firstName ?? ""} ${employee.person?.lastName ?? ""}`.trim();
  return name || null;
};

export const resolveAssignmentParticipantContext = async (
  prisma,
  { companyId, assignment, userId },
) => {
  const employeeId = await getActorEmployeeId(prisma, userId, companyId);

  if (employeeId === assignment.evaluateeEmployeeId) {
    return { role: "EVALUATEE", employeeId, participantRole: "evaluatee" };
  }
  if (
    employeeId &&
    assignment.evaluatorEmployeeId &&
    employeeId === assignment.evaluatorEmployeeId
  ) {
    return { role: "EVALUATOR", employeeId, participantRole: "evaluator" };
  }

  try {
    await assertCompanyAdmin(prisma, userId, companyId);
    return {
      role: "ADMIN",
      employeeId: employeeId ?? null,
      participantRole: "admin",
    };
  } catch {
    throw createError(
      employeeId
        ? "دسترسی به این تخصیص مجاز نیست"
        : "دسترسی مجاز نیست",
      403,
      "FORBIDDEN",
    );
  }
};

export const loadAssignmentParticipantProfiles = async (
  prisma,
  { companyId, assignment },
) => {
  const [evaluatee, evaluator] = await Promise.all([
    prisma.employee.findFirst({
      where: { id: assignment.evaluateeEmployeeId, companyId },
      select: employeeNameSelect,
    }),
    assignment.evaluatorEmployeeId
      ? prisma.employee.findFirst({
          where: { id: assignment.evaluatorEmployeeId, companyId },
          select: employeeNameSelect,
        })
      : Promise.resolve(null),
  ]);
  return {
    evaluatee: {
      employeeId: assignment.evaluateeEmployeeId,
      name: formatEmployeeDisplayName(evaluatee),
    },
    evaluator: assignment.evaluatorEmployeeId
      ? {
          employeeId: assignment.evaluatorEmployeeId,
          name: formatEmployeeDisplayName(evaluator),
        }
      : null,
  };
};

const findSharedConversation = async (prisma, { companyId, assignmentId }) => {
  const shared = await prisma.aiStudioConversation.findFirst({
    where: {
      companyId,
      evaluationAssignmentId: assignmentId,
      purpose: SHARED_ASSIGNMENT_AI_PURPOSE,
    },
  });
  if (shared) return shared;

  const legacy = await prisma.aiStudioConversation.findFirst({
    where: {
      companyId,
      evaluationAssignmentId: assignmentId,
      purpose: LEGACY_EVALUATEE_PURPOSE,
    },
  });
  if (!legacy) return null;

  return prisma.aiStudioConversation.update({
    where: { id: legacy.id },
    data: { purpose: SHARED_ASSIGNMENT_AI_PURPOSE },
  });
};

export const getOrCreateSharedAssignmentAiConversation = async (
  prisma,
  { companyId, assignmentId, createdByUserId },
) => {
  const existing = await findSharedConversation(prisma, {
    companyId,
    assignmentId,
  });
  if (existing) {
    return existing;
  }

  try {
    return await prisma.aiStudioConversation.create({
      data: {
        id: randomUUID(),
        userId: createdByUserId,
        companyId,
        evaluationAssignmentId: assignmentId,
        purpose: SHARED_ASSIGNMENT_AI_PURPOSE,
      },
    });
  } catch (error) {
    if (error?.code !== "P2002") {
      throw error;
    }
    const raced = await findSharedConversation(prisma, {
      companyId,
      assignmentId,
    });
    if (!raced) {
      throw createError(
        "ایجاد مکالمه مشترک انجام نشد",
        500,
        "ASSIGNMENT_AI_CONVERSATION_ERROR",
      );
    }
    return raced;
  }
};

export const assertSharedAssignmentAiConversationAccess = async (
  prisma,
  { userId, companyId, assignmentId, conversationId },
) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  await resolveAssignmentParticipantContext(prisma, {
    companyId,
    assignment,
    userId,
  });

  const conversation = await prisma.aiStudioConversation.findFirst({
    where: { id: conversationId },
  });
  if (
    !conversation ||
    conversation.companyId !== companyId ||
    conversation.evaluationAssignmentId !== assignmentId ||
    (conversation.purpose !== SHARED_ASSIGNMENT_AI_PURPOSE &&
      conversation.purpose !== LEGACY_EVALUATEE_PURPOSE)
  ) {
    throw new ChatServiceError("Conversation was not found.", 404, {
      code: "CONVERSATION_NOT_FOUND",
      retryable: false,
    });
  }

  return { conversation, assignment };
};

const isInitialPhaseOpenForAi = (assignment, now = new Date()) => {
  if (assignment.currentPhase !== "INITIAL") {
    return false;
  }
  const initialPhase = assignment.phases?.find((p) => p.phase === "INITIAL");
  if (!initialPhase || initialPhase.status === "CLOSED") {
    return false;
  }
  return new Date(initialPhase.closesAt) >= now;
};

export const assertCanPostAssignmentAiMessage = (assignment, now = new Date()) => {
  if (assignment.status !== "ACTIVE") {
    throw createError(
      "ارسال پیام در این وضعیت تخصیص مجاز نیست",
      409,
      "ASSIGNMENT_NOT_ACTIVE",
    );
  }
  if (isInitialPhaseOpenForAi(assignment, now)) {
    return;
  }
  if (isDuringPhaseOpen(assignment, now)) {
    return;
  }
  if (
    isFinalPhaseOpenForAi(assignment, now) &&
    assignment.relationship === "TOP_DOWN"
  ) {
    return;
  }

  if (assignment.currentPhase === "DURING") {
    throw createError(
      "مهلت مرحله حین دوره به پایان رسیده است",
      409,
      "DURING_PHASE_CLOSED",
    );
  }

  if (assignment.currentPhase === "FINAL") {
    throw createError(
      assignment.relationship === "TOP_DOWN"
        ? "مهلت مرحله پایان دوره به پایان رسیده است"
        : "در این روش ارزیابی، گفتگو در مرحله پایان دوره فعال نیست",
      409,
      "FINAL_PHASE_CLOSED",
    );
  }

  const initialPhase = assignment.phases?.find((p) => p.phase === "INITIAL");
  if (
    assignment.currentPhase === "INITIAL" &&
    (initialPhase?.status === "CLOSED" ||
      (initialPhase && new Date(initialPhase.closesAt) < now))
  ) {
    throw createError(
      "مهلت مرحله اولیه به پایان رسیده است",
      409,
      "INITIAL_PHASE_CLOSED",
    );
  }

  throw createError(
    "در این مرحله ارسال پیام به دستیار مجاز نیست",
    409,
    "ASSIGNMENT_AI_MESSAGING_CLOSED",
  );
};

export const mapConversationForApi = async (
  prisma,
  { conversation, assignment, participants },
) => ({
  assignmentId: assignment.id,
  conversationId: conversation.id,
  purpose: conversation.purpose,
  createdAt: conversation.createdAt,
  participants: {
    evaluatee: participants.evaluatee,
    evaluator: participants.evaluator,
  },
});