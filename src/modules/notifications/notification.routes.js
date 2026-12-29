import * as controller from "./notification.controller.js";

const notificationIdParams = {
  type: "object",
  required: ["notificationId"],
  additionalProperties: false,
  properties: {
    notificationId: { type: "string", format: "uuid" },
  },
};

export default async function notificationRoutes(fastify) {
  const preHandler = [fastify.authenticate];

  fastify.get(
    "/notifications",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            limit: { type: "integer", minimum: 1, maximum: 100 },
            cursor: { type: "string", format: "uuid" },
            filter: {
              type: "string",
              enum: ["all", "unread", "action_required"],
            },
          },
        },
      },
      preHandler,
    },
    controller.list,
  );

  fastify.get(
    "/notifications/unread-count",
    { preHandler },
    controller.unreadCount,
  );

  fastify.patch(
    "/notifications/:notificationId/read",
    {
      schema: { params: notificationIdParams },
      preHandler,
    },
    controller.markRead,
  );

  fastify.patch(
    "/notifications/read-all",
    { preHandler },
    controller.markAllRead,
  );
}