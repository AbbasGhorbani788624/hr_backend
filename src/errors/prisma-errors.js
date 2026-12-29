const PRISMA_CLIENT_KNOWN = "PrismaClientKnownRequestError";
const PRISMA_CLIENT_UNKNOWN = "PrismaClientUnknownRequestError";
const PRISMA_CLIENT_VALIDATION = "PrismaClientValidationError";

const isPrismaClientError = (error) => {
  if (!error || typeof error !== "object") {
    return false;
  }
  const name = error.name;
  if (
    name === PRISMA_CLIENT_KNOWN ||
    name === PRISMA_CLIENT_UNKNOWN ||
    name === PRISMA_CLIENT_VALIDATION
  ) {
    return true;
  }
  return typeof error.code === "string" && /^P\d{4}$/.test(error.code);
};

/**
 * Maps unhandled Prisma errors to a safe HTTP payload.
 * Returns null when the error is not Prisma or already has statusCode (domain error).
 *
 * @returns {{ statusCode: number, message: string, code: string, logPrismaCode?: string } | null}
 */
export const tryMapPrismaError = (error) => {
  if (!error || error.statusCode) {
    return null;
  }

  if (!isPrismaClientError(error)) {
    return null;
  }

  const prismaCode = typeof error.code === "string" ? error.code : undefined;

  if (error.name === PRISMA_CLIENT_VALIDATION) {
    return {
      statusCode: 400,
      message: "درخواست با ساختار دادهٔ پایگاه‌داده سازگار نیست.",
      code: "DATABASE_VALIDATION_ERROR",
      logPrismaCode: prismaCode,
    };
  }

  switch (prismaCode) {
    case "P2002":
      return {
        statusCode: 409,
        message: "این اطلاعات با دادهٔ موجود تداخل دارد یا تکراری است.",
        code: "UNIQUE_CONSTRAINT_VIOLATION",
        logPrismaCode: prismaCode,
      };
    case "P2025":
      return {
        statusCode: 404,
        message: "موردی پیدا نشد.",
        code: "NOT_FOUND",
        logPrismaCode: prismaCode,
      };
    case "P2003":
      return {
        statusCode: 409,
        message: "این عملیات به‌دلیل وابستگی داده‌ها امکان‌پذیر نیست.",
        code: "REFERENCE_CONSTRAINT_VIOLATION",
        logPrismaCode: prismaCode,
      };
    case "P2004":
      return {
        statusCode: 409,
        message: "محدودیت داده رعایت نشده است.",
        code: "CONSTRAINT_VIOLATION",
        logPrismaCode: prismaCode,
      };
    case "P2034":
      return {
        statusCode: 409,
        message: "داده هم‌زمان تغییر کرده است؛ دوباره تلاش کنید.",
        code: "TRANSACTION_CONFLICT",
        logPrismaCode: prismaCode,
      };
    default:
      return {
        statusCode: 500,
        message: "خطای داخلی سرور",
        code: "DATABASE_ERROR",
        logPrismaCode: prismaCode,
      };
  }
};