/**
 * Parsed JSON body of an API response in integration tests. The envelope shape differs per
 * endpoint and the tests assert on it directly, so it is deliberately untyped. Test code only;
 * keep this the single `any` escape instead of per-line eslint disables.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TTestJson = any;
