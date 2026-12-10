function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const ACCESS_TOKEN_TTL_SECONDS = envNumber("ACCESS_TOKEN_TTL_SECONDS", 15 * 60); // 15 minutes
export const REFRESH_TOKEN_TTL_DAYS = envNumber("REFRESH_TOKEN_TTL_DAYS", 1);
export const REFRESH_TOKEN_TTL_DAYS_REMEMBER_ME = envNumber("REFRESH_TOKEN_TTL_DAYS_REMEMBER_ME", 30);

export const REFRESH_TOKEN_COOKIE_NAME = "refresh_token";
export const REFRESH_TOKEN_COOKIE_PATH = "/api/auth";

export const LOGIN_SUCCESS_MESSAGE = "Logged in successfully";
export const LOGOUT_SUCCESS_MESSAGE = "Logged out successfully";
export const REFRESH_SUCCESS_MESSAGE = "Session refreshed successfully";
export const INVALID_CREDENTIALS_MESSAGE = "Invalid identifier or password";
export const INACTIVE_ACCOUNT_MESSAGE = "Your account is inactive. Contact an administrator.";
export const MISSING_ROLE_MESSAGE = "Your account has no role assigned. Contact an administrator.";
export const MISSING_REFRESH_TOKEN_MESSAGE = "Refresh token is missing";
export const INVALID_REFRESH_TOKEN_MESSAGE = "Invalid or expired refresh token";

export const CURRENT_USER_SUCCESS_MESSAGE = "Current user fetched successfully";
export const CHANGE_PASSWORD_SUCCESS_MESSAGE = "Password changed successfully";
export const SESSIONS_FETCHED_MESSAGE = "Active sessions fetched successfully";
export const SESSION_REVOKED_MESSAGE = "Session revoked successfully";
export const PROFILE_UPDATE_SUCCESS_MESSAGE = "Profile updated successfully";

export const AUTH_TOKEN_INVALID_CODE = "AUTH_TOKEN_INVALID";
export const AUTH_TOKEN_EXPIRED_CODE = "AUTH_TOKEN_EXPIRED";
export const AUTH_TOKEN_INVALID_MESSAGE = "Your session is invalid or has ended. Please log in again.";
export const AUTH_TOKEN_EXPIRED_MESSAGE = "Your session has expired. Please log in again.";

export const VALIDATION_FAILED_CODE = "VALIDATION_FAILED";
export const VALIDATION_FAILED_MESSAGE = "Validation failed";

export const RESOURCE_NOT_FOUND_CODE = "RESOURCE_NOT_FOUND";
export const RESOURCE_NOT_FOUND_MESSAGE = "Resource not found";

export const RATE_LIMITED_CODE = "RATE_LIMITED";
export const RATE_LIMITED_MESSAGE = "Too many attempts. Please try again later.";

export const CHANGE_PASSWORD_MAX_ATTEMPTS = envNumber("CHANGE_PASSWORD_MAX_ATTEMPTS", 5);
export const CHANGE_PASSWORD_WINDOW_MS = envNumber("CHANGE_PASSWORD_WINDOW_MS", 15 * 60 * 1000); // 15 minutes

export const LOGIN_MAX_ATTEMPTS = envNumber("LOGIN_MAX_ATTEMPTS", 10);
export const LOGIN_WINDOW_MS = envNumber("LOGIN_WINDOW_MS", 15 * 60 * 1000); // 15 minutes
