import { createError } from "../../../errors/error.js";

export const assertSuperAdmin = async (prisma, userId) => {
  const assignment = await prisma.userCompanyRole.findFirst({
    where: {
      userId,
      companyId: null,
      role: {
        is: {
          companyId: null,
          code: "SUPER_ADMIN",
        },
      },
    },
    select: {
      id: true,
    },
  });

  if (!assignment) {
    throw createError("دسترسی غیرمجاز است", 403, "FORBIDDEN");
  }

  return assignment;
};

const requireSuperAdmin = async (request, reply) => {
  try {
    await assertSuperAdmin(request.server.prisma, request.auth.userId);
  } catch (error) {
    if (error.code === "FORBIDDEN") {
      return reply.code(403).send({
        success: false,
        message: "دسترسی غیرمجاز است",
        code: "FORBIDDEN",
      });
    }

    throw error;
  }
};

export default requireSuperAdmin;
