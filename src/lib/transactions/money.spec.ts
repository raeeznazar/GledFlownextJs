import { describe, expect, it } from 'vitest';

import {
  calculateIncome,
  formatMoney,
  formatQuantity,
  isValidMoneyString,
  isValidQuantityString,
} from './money';

describe('money', () => {
  it('formats money with exactly two decimals', () => {
    expect(formatMoney('1250')).toBe('1250.00');
    expect(formatMoney('0.5')).toBe('0.50');
    expect(formatMoney('450.00')).toBe('450.00');
  });

  it('formats quantity without trailing zeros', () => {
    expect(formatQuantity('30.000')).toBe('30');
    expect(formatQuantity('2.500')).toBe('2.5');
  });

  it('calculates totals with decimal arithmetic (no float drift)', () => {
    const { subtotal, total } = calculateIncome('3', '0.10', '0.00');
    expect(subtotal.toFixed(2)).toBe('0.30');
    expect(total.toFixed(2)).toBe('0.30');
    expect(calculateIncome('0.1', '0.2', '0.00').subtotal.toFixed(2)).toBe('0.02');
  });

  it('rounds half-up to two decimals', () => {
    expect(calculateIncome('2.5', '0.05', '0.00').subtotal.toFixed(2)).toBe('0.13');
    expect(calculateIncome('1', '1.005', '0.00').subtotal.toFixed(2)).toBe('1.01');
  });

  it('applies the fixed discount', () => {
    expect(calculateIncome('30', '15.00', '50.00').total.toFixed(2)).toBe('400.00');
  });

  it('validates decimal string shapes', () => {
    expect(isValidMoneyString('10.5')).toBe(true);
    expect(isValidMoneyString('10.123')).toBe(false);
    expect(isValidMoneyString('-1')).toBe(false);
    expect(isValidMoneyString('1e3')).toBe(false);
    expect(isValidQuantityString('1.234')).toBe(true);
    expect(isValidQuantityString('1.2345')).toBe(false);
  });
});
