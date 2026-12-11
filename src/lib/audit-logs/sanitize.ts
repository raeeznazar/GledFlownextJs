import { REDACTED, SENSITIVE_KEY } from './constants';

const MAX_DEPTH = 8;

/** Deep copy with every sensitive-looking key's value replaced; also guards against deep nesting. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return REDACTED;
  }
  if (Array.isArray(value)) {
    return value.map(item => redact(item, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      SENSITIVE_KEY.test(key) ? REDACTED : redact(inner, depth + 1),
    ]),
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `changes` is stored as `{ field: { old, new } }`. Splits it into the spec's oldValue / newValue
 * maps (both null when the row records no field changes). Sensitive fields are redacted.
 */
export function splitChanges(changes: unknown): {
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
} {
  if (!isRecord(changes) || Object.keys(changes).length === 0) {
    return { oldValue: null, newValue: null };
  }
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  for (const [field, change] of Object.entries(changes)) {
    const pair = isRecord(change) ? change : { old: null, new: change };
    const hidden = SENSITIVE_KEY.test(field);
    oldValue[field] = hidden ? REDACTED : redact(pair['old'] ?? null);
    newValue[field] = hidden ? REDACTED : redact(pair['new'] ?? null);
  }
  return { oldValue, newValue };
}
