/**
 * Normalizes a phone number to E.164. A bare 10-digit number is assumed Indian
 * (the spec's documented default) and prefixed with +91. Returns null when the
 * input cannot be normalized to a plausible E.164 number.
 */
export function normalizePhoneToE164(raw: string): string | null {
  const trimmed = raw.trim();

  if (trimmed.startsWith("+")) {
    const digits = trimmed.slice(1).replace(/[\s-()]/g, "");
    if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
    return `+${digits}`;
  }

  const digitsOnly = trimmed.replace(/[\s-()]/g, "");
  if (/^\d{10}$/.test(digitsOnly)) {
    return `+91${digitsOnly}`;
  }

  return null;
}
