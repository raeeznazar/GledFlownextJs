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
// Scoped to the auth endpoints so the secret is never sent with page or other API requests.
export const REFRESH_TOKEN_COOKIE_PATH = "/api/auth";
// Cookies issued while the refresh token briefly lived at "/"; expired on every set/clear.
export const LEGACY_REFRESH_TOKEN_COOKIE_PATH = "/";

// Non-sensitive marker (value "1") that tells the proxy a session probably exists. It is a
// page pre-filter only; the refresh token itself never leaves REFRESH_TOKEN_COOKIE_PATH.
export const SESSION_PRESENT_COOKIE_NAME = "session_present";
export const SESSION_PRESENT_COOKIE_VALUE = "1";
export const SESSION_PRESENT_COOKIE_PATH = "/";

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

export const FORBIDDEN_CODE = "FORBIDDEN";
export const FORBIDDEN_MESSAGE = "You do not have permission to perform this action.";

export const BAD_REQUEST_CODE = "BAD_REQUEST";

export const USERS_FETCHED_MESSAGE = "Users fetched successfully";
export const USER_FETCHED_MESSAGE = "User fetched successfully";
export const USER_CREATED_MESSAGE = "User created successfully";
export const USER_UPDATED_MESSAGE = "User updated successfully";
export const USER_DEACTIVATED_MESSAGE = "User deactivated successfully";
export const USER_DELETED_MESSAGE = "User deleted successfully";
export const USER_REACTIVATED_MESSAGE = "User reactivated successfully";
export const USER_PASSWORD_RESET_MESSAGE = "Temporary password set successfully";
export const USER_PERMISSIONS_FETCHED_MESSAGE = "Permissions fetched successfully";
export const USER_PERMISSIONS_UPDATED_MESSAGE = "Permissions updated successfully";

export const USER_EMAIL_TAKEN_CODE = "USER_EMAIL_TAKEN";
export const USER_EMAIL_TAKEN_MESSAGE = "A user with this email already exists.";

export const USER_USERNAME_TAKEN_CODE = "USER_USERNAME_TAKEN";
export const USER_USERNAME_TAKEN_MESSAGE = "A user with this username already exists.";

export const USER_LAST_ADMIN_CODE = "USER_LAST_ADMIN";
export const USER_LAST_ADMIN_MESSAGE = "This action would leave the business without an active administrator.";

export const USER_CANNOT_DEACTIVATE_SELF_CODE = "USER_CANNOT_DEACTIVATE_SELF";
export const USER_CANNOT_DEACTIVATE_SELF_MESSAGE = "You cannot deactivate your own account.";

export const USER_CANNOT_DELETE_SELF_CODE = "USER_CANNOT_DELETE_SELF";
export const USER_CANNOT_DELETE_SELF_MESSAGE = "You cannot delete your own account.";

export const USER_IN_USE_CODE = "USER_IN_USE";
export const USER_IN_USE_MESSAGE =
  "This user has recorded activity and cannot be deleted. Deactivate the account instead.";

export const USER_CANNOT_CHANGE_OWN_ROLE_CODE = "USER_CANNOT_CHANGE_OWN_ROLE";
export const USER_CANNOT_CHANGE_OWN_ROLE_MESSAGE = "You cannot change your own role.";

export const USER_ALREADY_INACTIVE_CODE = "USER_ALREADY_INACTIVE";
export const USER_ALREADY_INACTIVE_MESSAGE = "This user is already inactive.";

export const USER_ALREADY_ACTIVE_CODE = "USER_ALREADY_ACTIVE";
export const USER_ALREADY_ACTIVE_MESSAGE = "This user is already active.";

export const ROLE_INACTIVE_CODE = "ROLE_INACTIVE";
export const ROLE_INACTIVE_MESSAGE = "This user's role is inactive. Assign an active role before reactivating.";

export const USER_USE_CHANGE_PASSWORD_CODE = "USER_USE_CHANGE_PASSWORD";
export const USER_USE_CHANGE_PASSWORD_MESSAGE = "Use the change-password endpoint to update your own password.";

export const PERMISSIONS_VERSION_CONFLICT_CODE = "PERMISSIONS_VERSION_CONFLICT";
export const PERMISSIONS_VERSION_CONFLICT_MESSAGE =
  "Permissions were changed by someone else. Reload and try again.";

export const PERMISSION_UNKNOWN_CODE = "PERMISSION_UNKNOWN";
export const PERMISSION_UNKNOWN_MESSAGE = "One or more permissions are not recognized.";

export const PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE_CODE = "PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE";
export const PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE_MESSAGE =
  "One or more permissions are not allowed for this role's experience.";

export const USER_MANAGE_PERMISSION = "user:manage";

export const USER_ADMIN_MAX_ATTEMPTS = envNumber("USER_ADMIN_MAX_ATTEMPTS", 20);
export const USER_ADMIN_WINDOW_MS = envNumber("USER_ADMIN_WINDOW_MS", 15 * 60 * 1000); // 15 minutes
export const USER_LIST_DEFAULT_LIMIT = envNumber("USER_LIST_DEFAULT_LIMIT", 20);
export const USER_LIST_MAX_LIMIT = envNumber("USER_LIST_MAX_LIMIT", 100);
export const MAX_PERMISSIONS_PER_REQUEST = 100;

export const INTERNAL_SERVER_ERROR_CODE = "INTERNAL_SERVER_ERROR";
export const INTERNAL_SERVER_ERROR_MESSAGE = "Something went wrong.";

export const ROLE_NOT_FOUND_MESSAGE = "Role not found.";

export const CATALOG_READ_MAX_REQUESTS = envNumber("CATALOG_READ_MAX_REQUESTS", 120);
export const CATALOG_READ_WINDOW_MS = envNumber("CATALOG_READ_WINDOW_MS", 60 * 1000); // 1 minute
