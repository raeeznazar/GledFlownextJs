import { describe, expect, it } from 'vitest';

import { toBusinessJson, toBusinessUpdateJson } from './mapper';

const row = {
  id: 'b1',
  name: 'Gled Prints',
  businessType: 'retail',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  setupCompleted: true,
  logoUrl: null,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-02T11:30:00Z'),
};

describe('toBusinessJson', () => {
  it('returns the full profile with ISO timestamps', () => {
    expect(toBusinessJson(row)).toEqual({
      ...row,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T11:30:00.000Z',
    });
  });

  it('passes the logo URL through', () => {
    expect(toBusinessJson({ ...row, logoUrl: 'https://x.test/l.png' }).logoUrl).toBe(
      'https://x.test/l.png',
    );
  });
});

describe('toBusinessUpdateJson', () => {
  it('returns only the documented subset', () => {
    expect(Object.keys(toBusinessUpdateJson(row)).sort()).toEqual([
      'businessType',
      'currency',
      'id',
      'name',
      'setupCompleted',
      'timezone',
      'updatedAt',
    ]);
  });

  it('serialises updatedAt as ISO', () => {
    expect(toBusinessUpdateJson(row).updatedAt).toBe('2026-12-02T11:30:00.000Z');
  });
});
