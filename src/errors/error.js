export const createError = (
  message,
  statusCode = 500,
  code = "INTERNAL_ERROR",
  details = null,
) => {
  const error = new Error(message);

  error.statusCode = statusCode;

  error.code = code;

  if (details) {
    error.details = details;
  }

  return error;
};

export const businessError = (
  message,
  code,
  details = null,
  statusCode = 400,
) => createError(message, statusCode, code, details);

export const unauthorizedError = (message = "دسترسی غیر مجاز است.") => {
  return createError(message, 401, "UNAUTHORIZED");
};

export const tokenExpiredError = (message = "توکن منقضی شده است.") => {
  return createError(message, 401, "TOKEN_EXPIRED");
};

export const badRequestError = (
  message = "درخواست نامعتبر است.",
  code = "BAD_REQUEST",
) => createError(message, 400, code);

export const notFoundError = (
  message = "موردی پیدا نشد.",
  code = "NOT_FOUND",
) => createError(message, 404, code);

export const forbiddenError = (
  message = "دسترسی غیرمجاز است.",
  code = "FORBIDDEN",
) => createError(message, 403, code);

export const conflictError = (
  message = "تداخل داده رخ داد.",
  code = "CONFLICT",
) => createError(message, 409, code);
