import { parsePhoneNumberFromString } from "libphonenumber-js";

/**
 * True when `value` is a real phone number for its country code (length and number plan checked
 * by libphonenumber-js), e.g. `+918086666448`. A number without a `+` is read as Indian.
 */
export function isValidPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return parsePhoneNumberFromString(trimmed, "IN")?.isValid() ?? false;
}
