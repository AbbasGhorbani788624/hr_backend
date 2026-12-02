const authenticate = async (request, reply) => {
  try {
    await request.jwtVerify();

    const { sub: userId, sessionId } = request.user;

    if (!userId || !sessionId) {
      return reply.code(401).send({
        success: false,
        message: "توکن احراز هویت معتبر نیست",
      });
    }

    const session = await request.server.prisma.userSession.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: {
          gt: new Date(),
        },
        user: {
          isActive: true,
        },
      },
      select: {
        id: true,
        userId: true,
      },
    });

    if (!session) {
      return reply.code(401).send({
        success: false,
        message: "نشست کاربری معتبر نیست یا منقضی شده است",
      });
    }

    request.auth = {
      userId: session.userId,
      sessionId: session.id,
    };
  } catch {
    return reply.code(401).send({
      success: false,
      message: "احراز هویت انجام نشد",
    });
  }
};

export default authenticate;
