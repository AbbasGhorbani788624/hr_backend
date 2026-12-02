export const validateQuery = (schema) => {
  return async function (request, reply) {
    try {
      request.query = await schema.validate(request.query, {
        abortEarly: false,
        stripUnknown: true,
      });
    } catch (error) {
      return reply.code(422).send({
        success: false,
        message: "خطا در اعتبارسنجی.",
        errors:
          error.inner?.map((err) => ({
            field: err.path,
            message: err.message,
          })) || [],
      });
    }
  };
};
