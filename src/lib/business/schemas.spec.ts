import { describe, expect, it } from 'vitest';

import { businessSetupSchema, businessUpdateSchema, isSupportedCurrency, isValidTimeZone } from './schemas';

describe('currency / timezone checks', () => {
  it('accepts real ISO 4217 codes only', () => {
    for (const ok of ['INR', 'USD', 'EUR']) expect(isSupportedCurrency(ok), ok).toBe(true);
    for (const bad of ['inr', 'IN', 'INRR', 'ZZZ', '', '123']) expect(isSupportedCurrency(bad), bad).toBe(false);
  });
  it('accepts canonical IANA zones only', () => {
    for (const ok of ['Asia/Kolkata', 'Europe/Berlin', 'UTC', 'America/Argentina/Buenos_Aires']) expect(isValidTimeZone(ok), ok).toBe(true);
    for (const bad of ['asia/kolkata', 'EST', 'Mars/Base', 'IST', '', 'Asia/']) expect(isValidTimeZone(bad), bad).toBe(false);
  });
});

describe('businessUpdateSchema', () => {
  it('trims the name and accepts a partial body', () => {
    expect(businessUpdateSchema.parse({ name: '  Gled Prints  ' })).toEqual({ name: 'Gled Prints' });
  });
  it('rejects an empty body and unknown or protected keys', () => {
    for (const body of [{}, { id: 'x' }, { setupCompleted: true }, { logoUrl: 'https://x.test/a.png' }, { businessId: 'x' }]) {
      expect(businessUpdateSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
  it('enforces name length 2..150, type slug, currency and timezone', () => {
    const bad = [{ name: 'A' }, { name: ' '.repeat(5) }, { name: 'x'.repeat(151) }, { businessType: 'Printing Shop' },
      { currency: 'inr' }, { currency: 'ZZZ' }, { timezone: 'Nowhere/City' }];
    for (const body of bad) expect(businessUpdateSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    expect(businessUpdateSchema.safeParse({ name: 'x'.repeat(150), businessType: 'printing', currency: 'INR', timezone: 'Asia/Kolkata' }).success).toBe(true);
  });
});

describe('businessSetupSchema', () => {
  it('requires every profile field', () => {
    expect(businessSetupSchema.safeParse({ name: 'Gled', businessType: 'printing', currency: 'INR' }).success).toBe(false);
    expect(businessSetupSchema.safeParse({ name: 'Gled', businessType: 'printing', currency: 'INR', timezone: 'Asia/Kolkata' }).success).toBe(true);
  });
});
