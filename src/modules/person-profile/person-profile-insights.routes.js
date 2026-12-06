import * as controller from "./person-profile-insights.controller.js";

const optionalAsOfQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    asOfDate: { type: "string", format: "date" },
  },
};

export default async function personProfileInsightsRoutes(fastify) {
  fastify.get(
    "/org-placement",
    {
      schema: { querystring: optionalAsOfQuery },
      preHandler: [fastify.authenticate],
    },
    controller.orgPlacement,
  );

  fastify.get(
    "/org-summary",
    {
      schema: { querystring: optionalAsOfQuery },
      preHandler: [fastify.authenticate],
    },
    controller.orgSummary,
  );

  fastify.get(
    "/resolution",
    {
      schema: { querystring: optionalAsOfQuery },
      preHandler: [fastify.authenticate],
    },
    controller.profileResolution,
  );

  fastify.get(
    "/assigned-content",
    {
      schema: { querystring: optionalAsOfQuery },
      preHandler: [fastify.authenticate],
    },
    controller.assignedProfileContent,
  );

  fastify.get(
    "/competency-unified",
    {
      schema: { querystring: optionalAsOfQuery },
      preHandler: [fastify.authenticate],
    },
    controller.unifiedCompetencyAssessment,
  );
}