import { describe, expect, it, vi } from 'vitest';

import {
  breakdownQuerySchema,
  insightsQuerySchema,
  itemsQuerySchema,
  parseAnalyticsQuery,
  summaryQuerySchema,
  trendsQuerySchema,
} from './schemas';

const q = (query: string): URLSearchParams => new URLSearchParams(query);
const uuid = '0198a2c0-0000-7000-8000-000000000001';

describe('analytics query schemas', () => {
  it('applies defaults', () => {
    const parsed = parseAnalyticsQuery(summaryQuerySchema, q(''));
    expect(parsed.compare).toBe('previous_period');
    expect(parsed.metrics).toBeUndefined();
  });

  it('rejects datePreset together with dateFrom/dateTo, and a lone date', () => {
    expect(() => parseAnalyticsQuery(summaryQuerySchema, q('datePreset=today&dateFrom=2026-01-01&dateTo=2026-01-02'))).toThrow();
    expect(() => parseAnalyticsQuery(summaryQuerySchema, q('dateFrom=2026-01-01'))).toThrow();
  });

  it('rejects impossible dates, unknown presets and compare values', () => {
    expect(() => parseAnalyticsQuery(summaryQuerySchema, q('dateFrom=2026-02-30&dateTo=2026-03-01'))).toThrow();
    expect(() => parseAnalyticsQuery(summaryQuerySchema, q('datePreset=forever'))).toThrow();
    expect(() => parseAnalyticsQuery(summaryQuerySchema, q('compare=weekly'))).toThrow();
  });

  it('parses and validates the metrics csv', () => {
    expect(parseAnalyticsQuery(summaryQuerySchema, q('metrics=grossRevenue,expenses')).metrics).toEqual(['grossRevenue', 'expenses']);
    expect(() => parseAnalyticsQuery(summaryQuerySchema, q('metrics=grossRevenue,revenue'))).toThrow();
    expect(() => parseAnalyticsQuery(trendsQuerySchema, q('metrics=margin'))).toThrow();
  });

  it('trends: granularity whitelist', () => {
    expect(parseAnalyticsQuery(trendsQuerySchema, q('granularity=week')).granularity).toBe('week');
    expect(() => parseAnalyticsQuery(trendsQuerySchema, q('granularity=hour'))).toThrow();
    expect(parseAnalyticsQuery(trendsQuerySchema, q('')).granularity).toBe('day');
  });

  it('breakdown: type/dimension required and categoryId only with subcategory', () => {
    expect(() => parseAnalyticsQuery(breakdownQuerySchema, q('dimension=category'))).toThrow();
    expect(() => parseAnalyticsQuery(breakdownQuerySchema, q('type=expense&dimension=recordedBy'))).toThrow();
    expect(() => parseAnalyticsQuery(breakdownQuerySchema, q('type=expense&dimension=subcategory'))).toThrow();
    expect(() => parseAnalyticsQuery(breakdownQuerySchema, q(`type=expense&dimension=category&categoryId=${uuid}`))).toThrow();
    expect(() => parseAnalyticsQuery(breakdownQuerySchema, q('type=expense&dimension=subcategory&categoryId=nope'))).toThrow();
    const ok = parseAnalyticsQuery(breakdownQuerySchema, q(`type=expense&dimension=subcategory&categoryId=${uuid}`));
    expect(ok.limit).toBe(10);
  });

  it('items: pagination and ranking bounds', () => {
    const parsed = parseAnalyticsQuery(itemsQuerySchema, q(''));
    expect([parsed.rankBy, parsed.sortOrder, parsed.limit, parsed.page]).toEqual(['revenue', 'desc', 10, 1]);
    for (const bad of ['limit=0', 'limit=101', 'page=0', 'rankBy=cost', 'sortOrder=up', 'itemType=bundle', 'page=1.5']) {
      expect(() => parseAnalyticsQuery(itemsQuerySchema, q(bad)), bad).toThrow();
    }
    expect(parseAnalyticsQuery(itemsQuerySchema, q('limit=100&page=3')).limit).toBe(100);
  });

  it('insights: kind and limit', () => {
    expect(parseAnalyticsQuery(insightsQuerySchema, q('kind=opportunity&limit=3'))).toMatchObject({ kind: 'opportunity', limit: 3 });
    expect(() => parseAnalyticsQuery(insightsQuerySchema, q('kind=tip'))).toThrow();
  });
});

describe('maximum custom range', () => {
  const ok = 'dateFrom=2023-01-01&dateTo=2028-01-04'; // 1830 days
  const tooLong = 'dateFrom=2023-01-01&dateTo=2028-01-05'; // 1831 days
  const withType = (query: string): string => `${query}&type=income&dimension=category`;

  it('rejects a range above ANALYTICS_MAX_RANGE_DAYS on summary, breakdown, items and insights', () => {
    expect(() => parseAnalyticsQuery(summaryQuerySchema, q(ok))).not.toThrow();
    for (const [schema, query] of [
      [summaryQuerySchema, tooLong],
      [breakdownQuerySchema, withType(tooLong)],
      [itemsQuerySchema, tooLong],
      [insightsQuerySchema, tooLong],
    ] as const) {
      expect(() => parseAnalyticsQuery(schema, q(query))).toThrow();
    }
  });

  it('reads the ceiling from the environment', () => {
    vi.stubEnv('ANALYTICS_MAX_RANGE_DAYS', '30');
    try {
      expect(() => parseAnalyticsQuery(summaryQuerySchema, q('dateFrom=2026-01-01&dateTo=2026-01-30'))).not.toThrow();
      expect(() => parseAnalyticsQuery(summaryQuerySchema, q('dateFrom=2026-01-01&dateTo=2026-01-31'))).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
