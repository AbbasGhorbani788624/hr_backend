import { createError } from "../../errors/error.js";
import {
  extractExternalAccessToken,
} from "./evaluation-external-access.helpers.js";
import { resolveExternalAccessContext } from "./evaluation-external-access-grant.service.js";
import * as externalFinalFormService from "./evaluation-external-final-form.service.js";
import {
  assignmentIdOnlyParamsSchema,
  externalFinalFormResponsesBodySchema,
  submitExternalFinalFormBodySchema,
} from "./evaluation.validation.js";

const loadExternalContext = async (request) => {
  const token = extractExternalAccessToken(request);
  try {
    const context = await resolveExternalAccessContext(request.server.prisma, {
      token,
      assignmentId: request.params.assignmentId,
    });
    return context;
  } catch (error) {
    if (error.statusCode) {
      throw error;
    }
    throw createError("دسترسی خارجی نامعتبر است", 401, "EXTERNAL_ACCESS_INVALID");
  }
};

const evaluationExternalAccessRoutes = async (fastify) => {
  fastify.get(
    "/assignments/:assignmentId/final-form",
    {
      schema: { params: assignmentIdOnlyParamsSchema },
    },
    async (request, reply) => {
      const context = await loadExternalContext(request);
      const data = await externalFinalFormService.getFinalFormForExternalContext(
        request.server.prisma,
        { context },
      );
      return reply.send({ success: true, data });
    },
  );

  fastify.patch(
    "/assignments/:assignmentId/final-form/responses",
    {
      schema: {
        params: assignmentIdOnlyParamsSchema,
        body: externalFinalFormResponsesBodySchema,
      },
    },
    async (request, reply) => {
      const context = await loadExternalContext(request);
      const data = await externalFinalFormService.updateFinalFormResponsesForExternalContext(
        request.server.prisma,
        { context, responses: request.body.responses },
      );
      return reply.send({ success: true, data });
    },
  );

  fastify.post(
    "/assignments/:assignmentId/final-form/submit",
    {
      schema: {
        params: assignmentIdOnlyParamsSchema,
        body: submitExternalFinalFormBodySchema,
      },
    },
    async (request, reply) => {
      const context = await loadExternalContext(request);
      const data = await externalFinalFormService.submitFinalFormForExternalContext(
        request.server.prisma,
        { context, responses: request.body?.responses },
      );
      return reply.send({ success: true, data });
    },
  );
};

export default evaluationExternalAccessRoutes;