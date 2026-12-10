import { describe, expect, it } from 'vitest';

import { fixtureSeedRefusal } from './assert-safe-db';

const URL_TEST = 'postgres://u:p@localhost/gled_test';
const URL_DEV = 'postgres://u:p@localhost/gled_flow';

describe('fixtureSeedRefusal', () => {
  it('allows _test databases outside production', () => {
    expect(fixtureSeedRefusal(URL_TEST, {})).toBeNull();
  });
  it('refuses production regardless of override', () => {
    expect(fixtureSeedRefusal(URL_TEST, { NODE_ENV: 'production' })).not.toBeNull();
    expect(
      fixtureSeedRefusal(URL_DEV, { NODE_ENV: 'production', ALLOW_FIXTURE_SEED: '1' }),
    ).not.toBeNull();
  });
  it('refuses other names unless ALLOW_FIXTURE_SEED=1', () => {
    expect(fixtureSeedRefusal(URL_DEV, {})).not.toBeNull();
    expect(fixtureSeedRefusal(URL_DEV, { ALLOW_FIXTURE_SEED: '1' })).toBeNull();
  });
  it('refuses missing or invalid urls', () => {
    expect(fixtureSeedRefusal(undefined, {})).not.toBeNull();
    expect(fixtureSeedRefusal('nope', {})).not.toBeNull();
  });
});
