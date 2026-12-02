import * as authService from "./auth.service.js";

import { setAuthCookies, clearAuthCookies } from "../../utils/cookie.js";

import { success } from "../../utils/response.js";

// LOGIN
export const login = async (request, reply) => {
  const { identifier, password } = request.body;

  const result = await authService.login(request.server, {
    identifier,
    password,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"] || null,
  });

  setAuthCookies(reply, result.accessToken, result.refreshToken);

  return success(
    reply,
    {
      user: result.user,
    },
    "ورود با موفقیت انجام شد",
  );
};

// REFRESH
export const refresh = async (request, reply) => {
  const refreshToken = request.cookies?.refresh_token;

  let result;
  try {
    result = await authService.refresh(request.server, refreshToken);
  } catch (error) {
    if (error.statusCode === 401 || error.statusCode === 403) {
      clearAuthCookies(reply);
    }

    throw error;
  }

  setAuthCookies(reply, result.accessToken, result.refreshToken);

  return success(
    reply,
    {
      user: result.user,
    },
    "توکن با موفقیت تمدید شد",
  );
};

// LOGOUT
export const logout = async (request, reply) => {
  const refreshToken = request.cookies?.refresh_token;

  await authService.logout(request.server, refreshToken);

  clearAuthCookies(reply);

  return success(reply, null, "خروج با موفقیت انجام شد");
};

// ME
export const me = async (request, reply) => {
  const user = await authService.me(request.server, request.auth.userId);

  return success(reply, { user }, "اطلاعات کاربر دریافت شد");
};

export const updateSuperAdminProfile = async (request, reply) => {
  const user = await authService.updateSuperAdminProfile(request.server, {
    userId: request.auth.userId,
    ...request.body,
  });

  return success(reply, { user }, "اطلاعات حساب با موفقیت به‌روزرسانی شد");
};

// CHANGE USERNAME
export const changeUsername = async (request, reply) => {
  const user = await authService.changeUsername(request.server, {
    userId: request.auth.userId,
    username: request.body.username,
    currentPassword: request.body.currentPassword,
  });

  return success(reply, { user }, "نام کاربری با موفقیت تغییر کرد");
};

// CHANGE PASSWORD
export const changePassword = async (request, reply) => {
  await authService.changePassword(request.server, {
    userId: request.auth.userId,
    currentPassword: request.body.currentPassword,
    newPassword: request.body.newPassword,
  });

  clearAuthCookies(reply);

  return success(reply, null, "رمز عبور تغییر کرد؛ لطفاً دوباره وارد شوید");
};
