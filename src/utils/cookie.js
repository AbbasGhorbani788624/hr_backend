export const setAuthCookies = (reply, accessToken, refreshToken) => {
  const isProd = process.env.NODE_ENV === "production";

  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  };

  // Access Token: 15 minutes
  reply.setCookie("access_token", accessToken, {
    ...cookieOptions,
    maxAge: 15 * 60,
  });

  // Refresh Token: 1 day
  reply.setCookie("refresh_token", refreshToken, {
    ...cookieOptions,
    maxAge: 24 * 60 * 60,
  });
};

export const clearAuthCookies = (reply) => {
  const isProd = process.env.NODE_ENV === "production";

  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  };

  reply.clearCookie("access_token", cookieOptions);
  reply.clearCookie("refresh_token", cookieOptions);
};
