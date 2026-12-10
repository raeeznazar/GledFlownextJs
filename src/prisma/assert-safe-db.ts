const TEST_SUFFIX = '_test';

export interface ISafeDbEnv {
  readonly NODE_ENV?: string | undefined;
  readonly ALLOW_FIXTURE_SEED?: string | undefined;
}

/** Returns null when seeding fixtures is allowed, else the reason it is refused. */
export function fixtureSeedRefusal(url: string | undefined, env: ISafeDbEnv): string | null {
  if (env.NODE_ENV === 'production') {
    return 'refusing to seed fixtures with NODE_ENV=production';
  }
  if (!url) {
    return 'DATABASE_URL is not set';
  }
  let name: string;
  try {
    name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    return 'DATABASE_URL is not a valid URL';
  }
  if (name.endsWith(TEST_SUFFIX) || env.ALLOW_FIXTURE_SEED === '1') {
    return null;
  }
  return `database "${name}" does not end with "${TEST_SUFFIX}"; set ALLOW_FIXTURE_SEED=1 to override`;
}

/** Throws unless the current process environment is safe for fixture seeding. */
export function assertSafeFixtureDb(): void {
  const reason = fixtureSeedRefusal(process.env['DATABASE_URL'], {
    NODE_ENV: process.env['NODE_ENV'],
    ALLOW_FIXTURE_SEED: process.env['ALLOW_FIXTURE_SEED'],
  });
  if (reason) {
    throw new Error(`Fixture seed blocked: ${reason}`);
  }
}
