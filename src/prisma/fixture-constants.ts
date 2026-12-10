/** Shared password for fixture users; override with FIXTURE_PASSWORD. Dev/test databases only. */
export const FIXTURE_PASSWORD: string = process.env['FIXTURE_PASSWORD'] ?? 'Passw0rd!x';
