const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "@#$%&*?";
/** Letters and digits drop look-alikes (O/0, l/1/I) so the password survives being read aloud. */
const ALPHABET = LETTERS + DIGITS + SYMBOLS;

/** The API needs 8-128 characters with a letter and a digit; 12 leaves a wide margin. */
const DEFAULT_LENGTH = 12;
const MIN_LENGTH = 8;

/** Uniform integer in [0, max). */
function randomBelow(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while ((buffer[0] as number) >= limit);
  return (buffer[0] as number) % max;
}

/** Uniform pick from `chars` using the browser's CSPRNG (rejection sampling, no modulo bias). */
function pick(chars: string): string {
  return chars[randomBelow(chars.length)] as string;
}

/**
 * A random one-time password that satisfies the server policy (a letter and a digit are always
 * present). Meant to be shown to the admin once; the user must change it at next login.
 */
export function generateTemporaryPassword(length: number = DEFAULT_LENGTH): string {
  const size = Math.max(length, MIN_LENGTH);
  const chars = [pick(LETTERS), pick(DIGITS)];
  while (chars.length < size) chars.push(pick(ALPHABET));
  // Fisher-Yates, so the guaranteed letter and digit are not always first.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomBelow(i + 1);
    [chars[i], chars[j]] = [chars[j] as string, chars[i] as string];
  }
  return chars.join("");
}
