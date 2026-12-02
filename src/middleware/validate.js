export const validate = (schema) => {
  return async function (request, reply) {
    try {
      request.body = await schema.validate(request.body, {
        abortEarly: false,
        stripUnknown: true,
      });
    } catch (error) {
      return reply.code(422).send({
        success: false,
        message: "خطا در اعتبار سنجی .",
        errors:
          error.inner?.map((err) => ({
            field: err.path,
            message: err.message,
          })) || [],
      });
    }
  };
};
