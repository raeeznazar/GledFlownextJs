import { describe, expect, it } from 'vitest';

import { toDecimal } from '../transactions/money';
import { buildMetric, sum } from './metrics';
import { isRealCalendarDate, parseSummaryQuery } from './schemas';
import { resolveWindows, windowToIso } from './windows';

const IST = 'Asia/Kolkata';
const q = (s: string): URLSearchParams => new URLSearchParams(s);

describe('summary query', () => {
  it('defaults compare to previous_day and accepts the three modes', () => {
    expect(parseSummaryQuery(q('')).compare).toBe('previous_day');
    for (const mode of ['previous_day', 'same_day_last_week', 'none']) {
      expect(parseSummaryQuery(q(`compare=${mode}`)).compare).toBe(mode);
    }
  });
  it('rejects malformed, impossible and rolled-over dates and unknown compare values', () => {
    for (const bad of ['date=2026-9-1', 'date=2026-02-30', 'date=2026-13-01', 'date=abc', 'date=2026-09-23T10:00:00Z', 'compare=weekly']) {
      expect(() => parseSummaryQuery(q(bad)), bad).toThrowError();
    }
    expect(isRealCalendarDate('2028-02-29')).toBe(true);
    expect(isRealCalendarDate('2026-02-29')).toBe(false);
  });
});

describe('comparison windows (business timezone)', () => {
  // 2026-09-23 05:35:00 UTC = 11:05 IST.
  const now = new Date('2026-09-23T05:35:00Z');
  it('compares today-so-far with yesterday up to the same clock time [D-37]', () => {
    const w = resolveWindows(undefined, 'previous_day', IST, now);
    if ('error' in w) throw new Error('unexpected');
    expect(w.date).toBe('2026-09-23');
    expect(w.isToday).toBe(true);
    const range = windowToIso(w.previous!, IST);
    expect(range).toEqual({ from: '2026-09-22T00:00:00+05:30', to: '2026-09-22T11:05:00+05:30' });
    expect(windowToIso(w.current, IST).from).toBe('2026-09-23T00:00:00+05:30');
  });
  it('uses the whole comparison day for a past date', () => {
    const w = resolveWindows('2026-09-20', 'previous_day', IST, now);
    if ('error' in w) throw new Error('unexpected');
    expect(windowToIso(w.previous!, IST)).toEqual({ from: '2026-09-19T00:00:00+05:30', to: '2026-09-20T00:00:00+05:30' });
  });
  it('same_day_last_week goes back exactly 7 days', () => {
    const w = resolveWindows(undefined, 'same_day_last_week', IST, now);
    if ('error' in w) throw new Error('unexpected');
    expect(windowToIso(w.previous!, IST)).toEqual({ from: '2026-09-16T00:00:00+05:30', to: '2026-09-16T11:05:00+05:30' });
  });
  it('compare=none has no previous window', () => {
    const w = resolveWindows(undefined, 'none', IST, now);
    if ('error' in w) throw new Error('unexpected');
    expect(w.previous).toBeNull();
  });
  it('rejects a future business date', () => {
    expect(resolveWindows('2026-09-24', 'none', IST, now)).toEqual({ error: 'FUTURE_DATE' });
  });
  it('derives "today" from the business timezone, not UTC (midnight boundary)', () => {
    // 2026-09-22 19:00 UTC is already 2026-09-23 00:30 in IST.
    const w = resolveWindows(undefined, 'none', IST, new Date('2026-09-22T19:00:00Z'));
    if ('error' in w) throw new Error('unexpected');
    expect(w.date).toBe('2026-09-23');
    // ... and 18:29 UTC is still the 22nd.
    const before = resolveWindows(undefined, 'none', IST, new Date('2026-09-22T18:29:00Z'));
    if ('error' in before) throw new Error('unexpected');
    expect(before.date).toBe('2026-09-22');
  });
  it('handles a 23-hour DST day without shifting the day boundaries', () => {
    const ny = 'America/New_York';
    const w = resolveWindows('2026-03-08', 'none', ny, new Date('2026-03-09T12:00:00Z'));
    if ('error' in w) throw new Error('unexpected');
    expect(w.current.to.getTime() - w.current.from.getTime()).toBe(23 * 3600 * 1000);
    expect(windowToIso(w.current, ny)).toEqual({ from: '2026-03-08T00:00:00-05:00', to: '2026-03-09T00:00:00-04:00' });
  });
});

describe('metrics', () => {
  const d = toDecimal;
  it('computes the spec examples', () => {
    expect(buildMetric(d('18450.00'), d('16200.00'))).toEqual({ value: '18450.00', previous: '16200.00', changePct: 13.9, direction: 'up' });
    expect(buildMetric(d('3950.00'), d('5100.00'))).toMatchObject({ changePct: -22.5, direction: 'down' });
    expect(buildMetric(d('14350.00'), d('11100.00'))).toMatchObject({ changePct: 29.3, direction: 'up' });
    expect(buildMetric(d('18300.00'), d('16200.00'))).toMatchObject({ changePct: 13, direction: 'up' });
  });
  it('previous = 0 gives null changePct but a derived direction', () => {
    expect(buildMetric(d('150'), d('0'))).toEqual({ value: '150.00', previous: '0.00', changePct: null, direction: 'up' });
    expect(buildMetric(d('0'), d('0'))).toEqual({ value: '0.00', previous: '0.00', changePct: null, direction: 'flat' });
  });
  it('equal values are flat with 0%', () => {
    expect(buildMetric(d('10'), d('10'))).toMatchObject({ changePct: 0, direction: 'flat' });
  });
  it('divides by |previous| so a negative baseline keeps a sensible sign', () => {
    expect(buildMetric(d('-50'), d('-100'))).toMatchObject({ changePct: 50, direction: 'up' });
  });
  it('compare=none returns nulls, not fabricated zeros', () => {
    expect(buildMetric(d('5'), null)).toEqual({ value: '5.00', previous: null, changePct: null, direction: null });
  });
  it('sums money exactly (no floating-point drift)', () => {
    expect(sum(['0.10', '0.20']).toFixed(2)).toBe('0.30');
    expect(buildMetric(sum(Array(10).fill('0.10')), d('1.00')).direction).toBe('flat');
  });
});
