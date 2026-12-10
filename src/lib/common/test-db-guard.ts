import type { describe } from 'vitest';

/** Databases that integration suites may mutate: any name ending `_test`, or this fixed one. */
const SAFE_EXACT_NAMES: readonly string[] = ['gled_flow_txn_test'];
const SAFE_SUFFIX = '_test';

/** True only when the URL's database name ends with `_test` (so "latest"/"contest" fail). */
export function isSafeTestDatabaseUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
    return SAFE_EXACT_NAMES.includes(name) || name.endsWith(SAFE_SUFFIX);
  } catch {
    return false;
  }
}

/** Picks `describe` or `describe.skip` for an integration suite, warning once when skipping. */
export function selectIntegrationSuite(
  suiteName: string,
  databaseUrl: string | undefined,
  suite: typeof describe,
): typeof describe | typeof describe.skip {
  if (isSafeTestDatabaseUrl(databaseUrl)) {
    return suite;
  }
  console.warn(
    `[integration] Skipping "${suiteName}": DATABASE_URL database name must end with "_test".`,
  );
  return suite.skip;
}
