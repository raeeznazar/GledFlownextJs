import { MAX_EMAIL_LENGTH, MAX_NOTES_LENGTH } from "@/lib/customers/constants";
import { MAX_PAYEE_LENGTH, MAX_REMARKS_LENGTH } from "@/lib/transactions/constants";

/** Client names for the API's own limits: one source of truth, the server constants. */
export const REMARKS_MAX_LENGTH = MAX_REMARKS_LENGTH;
export const PAYEE_MAX_LENGTH = MAX_PAYEE_LENGTH;
export const CUSTOMER_NOTES_MAX_LENGTH = MAX_NOTES_LENGTH;
export const EMAIL_MAX_LENGTH = MAX_EMAIL_LENGTH;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** True when `value` looks like a deliverable email address (one @, a dotted domain, no spaces). */
export function isValidEmail(value: string): boolean {
  return value.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(value);
}

/** Most spaces allowed in a row inside a text field. */
const MAX_CONSECUTIVE_SPACES = 2;

/**
 * Cleans free text as the user types: no leading spaces, no run of more than two spaces in a
 * row, and at most `maxLength` characters. Trailing spaces are kept so typing a word and then a
 * space still works; trim on submit.
 */
export function sanitizeFreeText(text: string, maxLength: number): string {
  const tooManySpaces = new RegExp(` {${MAX_CONSECUTIVE_SPACES + 1},}`, "g");
  return text
    .replace(/^\s+/, "")
    .replace(tooManySpaces, " ".repeat(MAX_CONSECUTIVE_SPACES))
    .slice(0, maxLength);
}
