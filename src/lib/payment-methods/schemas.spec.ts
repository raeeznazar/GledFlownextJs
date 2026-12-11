import { describe, expect, it } from 'vitest';

import { toPaymentMethodDto } from './mapper';
import { mapUniqueViolation } from './errors';
import { paymentMethodCreateSchema, paymentMethodListQuerySchema, paymentMethodUpdateSchema, parseId } from './schemas';

describe('paymentMethodCreateSchema', () => {
  const ok = { name: 'UPI', code: 'upi' };
  it('accepts the minimum, trims, and turns a blank description into null', () => {
    expect(paymentMethodCreateSchema.parse({ ...ok, name: '  UPI  ', description: '   ' })).toMatchObject({ name: 'UPI', description: null });
  });
  it('validates name 2..60, code format and length, description, sortOrder', () => {
    const bad = [{ name: 'U' }, { name: 'x'.repeat(61) }, { code: 'U' }, { code: 'UPI' }, { code: 'bank-transfer' }, { code: 'bank transfer' },
      { code: 'x'.repeat(51) }, { description: 'x'.repeat(256) }, { sortOrder: -1 }, { sortOrder: 1.5 }, { sortOrder: '2' }];
    for (const patch of bad) expect(paymentMethodCreateSchema.safeParse({ ...ok, ...patch }).success, JSON.stringify(patch)).toBe(false);
    expect(paymentMethodCreateSchema.safeParse({ ...ok, code: 'bank_transfer_2', sortOrder: 0 }).success).toBe(true);
  });
  it('rejects isActive/status/id/businessId', () => {
    for (const extra of [{ isActive: false }, { status: 'inactive' }, { id: 'x' }, { businessId: 'x' }]) {
      expect(paymentMethodCreateSchema.safeParse({ ...ok, ...extra }).success).toBe(false);
    }
  });
});

describe('paymentMethodUpdateSchema', () => {
  it('requires one field, allows a null description, and never accepts code or status', () => {
    expect(paymentMethodUpdateSchema.safeParse({}).success).toBe(false);
    expect(paymentMethodUpdateSchema.parse({ description: null })).toEqual({ description: null });
    for (const body of [{ code: 'x_y' }, { isActive: true }, { status: 'active' }, { id: 'x' }, { createdAt: 'x' }]) {
      expect(paymentMethodUpdateSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe('paymentMethodListQuerySchema', () => {
  it('defaults to status=all, sortOrder asc, page 1, limit 20', () => {
    const q = paymentMethodListQuerySchema.parse({});
    expect([q.status, q.sortBy, q.sortOrder, q.page, q.limit]).toEqual(['all', 'sortOrder', 'asc', 1, 20]);
  });
  it('rejects bad status, sort, paging', () => {
    for (const bad of [{ status: 'x' }, { sortBy: 'code' }, { sortOrder: 'up' }, { limit: '101' }, { page: '0' }, { search: 'a' }]) {
      expect(paymentMethodListQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('helpers', () => {
  it('parseId rejects a malformed UUID with 422 details', () => {
    expect(() => parseId('abc', 'paymentMethodId')).toThrowError();
    expect(parseId('0F8B6C1E-6B1B-4B1B-8B1B-0F8B6C1E6B1B', 'x')).toBe('0f8b6c1e-6b1b-4b1b-8b1b-0f8b6c1e6b1b');
  });
  it('maps unique-index violations to the documented 409 codes', () => {
    const code = mapUniqueViolation(new Error('duplicate key value violates unique constraint "payment_methods_code_key"')) as { status: number; code: string };
    expect([code.status, code.code]).toEqual([409, 'DUPLICATE_PAYMENT_METHOD_CODE']);
    const name = mapUniqueViolation({ cause: { code: '23505', constraint: 'payment_methods_name_lower_unique' } }) as { code: string };
    expect(name.code).toBe('DUPLICATE_PAYMENT_METHOD_NAME');
    const other = new Error('boom');
    expect(mapUniqueViolation(other)).toBe(other);
  });
  it('maps status to isActive and exposes usageCount', () => {
    const row = { id: 'i', name: 'Cash', code: 'cash', description: null, sortOrder: 1, status: 'inactive', createdAt: new Date(0), updatedAt: new Date(0) };
    expect(toPaymentMethodDto(row, 7)).toMatchObject({ isActive: false, usageCount: 7, createdAt: '1970-01-01T00:00:00.000Z' });
  });
});
