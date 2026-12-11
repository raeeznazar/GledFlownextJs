import { describe, expect, it } from 'vitest';

import { collectionToJson, mergeCollection } from './collection';
import type { IBreakdownRow } from './repository';

const row = (key: string | null, label: string, value: string): IBreakdownRow => ({ key, label, value, count: 1, previous: '0' });

describe('mergeCollection', () => {
  it('income only', () => {
    const c = mergeCollection([row('cash', 'Cash', '100.00')], []);
    expect(collectionToJson(c)).toEqual({ total: '100.00', byPaymentMethod: [{ paymentMethod: { id: 'cash', name: 'Cash' }, amount: '100.00' }] });
  });

  it('subtracts refunds under the method they were paid back through', () => {
    const c = mergeCollection([row('cash', 'Cash', '100.00'), row('upi', 'UPI', '50.00')], [row('upi', 'UPI', '20.00')]);
    expect(c.byPaymentMethod.map(m => [m.name, m.amount.toFixed(2)])).toEqual([['Cash', '100.00'], ['UPI', '30.00']]);
    expect(c.total.toFixed(2)).toBe('130.00');
  });

  it('a refund through a method with no sales makes that method negative (cash handed back)', () => {
    const c = mergeCollection([row('upi', 'UPI', '50.00')], [row('cash', 'Cash', '20.00')]);
    expect(c.byPaymentMethod.map(m => [m.name, m.amount.toFixed(2)])).toEqual([['UPI', '50.00'], ['Cash', '-20.00']]);
    expect(c.total.toFixed(2)).toBe('30.00');
  });

  it('nothing in the window -> zero total, no methods', () => {
    expect(collectionToJson(mergeCollection([], []))).toEqual({ total: '0.00', byPaymentMethod: [] });
  });

  it('a fully refunded method is a zero collection, still listed', () => {
    const c = mergeCollection([row('cash', 'Cash', '40.00')], [row('cash', 'Cash', '40.00')]);
    expect(collectionToJson(c).byPaymentMethod).toEqual([{ paymentMethod: { id: 'cash', name: 'Cash' }, amount: '0.00' }]);
  });

  it('is exact to the cent (no float drift) and orders ties by name', () => {
    const c = mergeCollection([row('a', 'B', '0.10'), row('b', 'A', '0.10'), row('c', 'C', '0.20')], []);
    expect(c.total.toFixed(2)).toBe('0.40');
    expect(c.byPaymentMethod.map(m => m.name)).toEqual(['C', 'A', 'B']);
  });
});
