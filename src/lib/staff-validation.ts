/** Limits shared by the Add / Edit Staff forms (the API enforces the same values). */
export const STAFF_MIN_NAME_LENGTH = 2;
export const STAFF_MAX_NAME_LENGTH = 100;
export const STAFF_MIN_USERNAME_LENGTH = 3;
export const STAFF_MAX_USERNAME_LENGTH = 50;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

/** A message for an invalid email, or `null` when it is valid (callers decide if blank is allowed). */
export function emailError(value: string): string | null {
  const email = value.trim();
  if (email === "") return null;
  return EMAIL_PATTERN.test(email) ? null : "Enter a valid email, like name@example.com";
}

/** A message for an invalid username, or `null` when it is blank or valid. */
export function usernameError(value: string): string | null {
  const username = value.trim().toLowerCase();
  if (username === "") return null;
  if (username.length < STAFF_MIN_USERNAME_LENGTH) {
    return `Username must be at least ${STAFF_MIN_USERNAME_LENGTH} characters`;
  }
  if (username.length > STAFF_MAX_USERNAME_LENGTH) {
    return `Username can be at most ${STAFF_MAX_USERNAME_LENGTH} characters`;
  }
  return USERNAME_PATTERN.test(username) ? null : "Use only letters, numbers, dot, dash or underscore";
}

/** A message for an invalid full name, or `null` when it is valid. */
export function fullNameError(value: string): string | null {
  const name = value.trim();
  if (name.length < STAFF_MIN_NAME_LENGTH) {
    return `Name must be at least ${STAFF_MIN_NAME_LENGTH} characters`;
  }
  return name.length > STAFF_MAX_NAME_LENGTH
    ? `Name can be at most ${STAFF_MAX_NAME_LENGTH} characters`
    : null;
}
