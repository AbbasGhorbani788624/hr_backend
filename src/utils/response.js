export const success = (
  reply,
  data = null,
  message = "Success",
  status = 200,
) => {
  return reply.code(status).send({
    success: true,
    message,
    data,
  });
};

export const created = (reply, data = null, message = "Created") => {
  return reply.code(201).send({
    success: true,
    message,
    data,
  });
};

export const errorResponse = (reply, statusCode, message, data = null) => {
  return reply.code(statusCode).send({
    success: false,
    message,
    data,
  });
};
