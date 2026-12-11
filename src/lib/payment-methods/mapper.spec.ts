import { describe, expect, it } from 'vitest';

import { toPaymentMethodDto } from './mapper';

const row = {
  id: 'pm1',
  name: 'Cash',
  code: 'cash',
  description: null,
  sortOrder: 2,
  status: 'active',
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-02T11:30:00Z'),
};

describe('toPaymentMethodDto', () => {
  it('maps the row and attaches the usage count', () => {
    expect(toPaymentMethodDto(row, 7)).toEqual({
      id: 'pm1',
      name: 'Cash',
      code: 'cash',
      description: null,
      sortOrder: 2,
      isActive: true,
      usageCount: 7,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T11:30:00.000Z',
    });
  });

  it('marks any non-active status as inactive', () => {
    expect(toPaymentMethodDto({ ...row, status: 'inactive' }, 0).isActive).toBe(false);
  });

  it('keeps a description when present', () => {
    expect(toPaymentMethodDto({ ...row, description: 'Notes and coins' }, 0).description).toBe(
      'Notes and coins',
    );
  });
});
