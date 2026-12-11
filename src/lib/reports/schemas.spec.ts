import { describe, expect, it } from 'vitest';

import { ApiError } from '../common/errors';

import { createExportBodySchema, parseReportExportQuery, parseReportQuery, parseReportType } from './schemas';

const q = (query: string) => () => parseReportQuery(new URLSearchParams(query));

describe('report type', () => {
  it('accepts the three types', () => {
    expect(parseReportType('revenue')).toBe('revenue');
    expect(parseReportType('profitability')).toBe('profitability');
  });
  it('maps an unknown type (including "custom") to 404 REPORT_TYPE_NOT_FOUND', () => {
    for (const bad of ['custom', 'REVENUE', '']) {
      try {
        parseReportType(bad);
        expect.unreachable();
      } catch (error) {
        expect(error).toMatchObject({ status: 404, code: 'REPORT_TYPE_NOT_FOUND' });
      }
    }
  });
});

describe('RPT-01 query', () => {
  it('defaults compare to previous_period and leaves granularity automatic', () => {
    const parsed = parseReportQuery(new URLSearchParams('datePreset=this_month'));
    expect(parsed.compare).toBe('previous_period');
    expect(parsed.granularity).toBeUndefined();
  });
  it('accepts a custom range', () => {
    expect(q('dateFrom=2026-01-01&dateTo=2026-01-31&compare=none')()).toMatchObject({ compare: 'none' });
  });
  it.each([
    ['no range', ''],
    ['preset and dates', 'datePreset=today&dateFrom=2026-01-01&dateTo=2026-01-02'],
    ['only dateFrom', 'dateFrom=2026-01-01'],
    ['dateFrom after dateTo', 'dateFrom=2026-02-01&dateTo=2026-01-01'],
    ['bad preset', 'datePreset=custom'],
    ['bad date', 'dateFrom=2026-02-30&dateTo=2026-03-01'],
    ['bad compare', 'datePreset=today&compare=yearly'],
    ['bad granularity', 'datePreset=today&granularity=hour'],
  ])('rejects %s with 400', (_name, query) => {
    try {
      q(query)();
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(400);
    }
  });
});

describe('RPT-02 query', () => {
  it('requires a valid format', () => {
    expect(parseReportExportQuery(new URLSearchParams('datePreset=today&format=pdf')).format).toBe('pdf');
    expect(() => parseReportExportQuery(new URLSearchParams('datePreset=today'))).toThrow();
    expect(() => parseReportExportQuery(new URLSearchParams('datePreset=today&format=docx'))).toThrow();
  });
});

describe('EXP-01 body (Phase 2 schema)', () => {
  it('validates a report export request', () => {
    const ok = createExportBodySchema.safeParse({
      type: 'report', reportType: 'revenue', format: 'xlsx', filters: { datePreset: 'this_month' },
    });
    expect(ok.success).toBe(true);
    expect(createExportBodySchema.safeParse({ type: 'report', reportType: 'x', format: 'xlsx', filters: {} }).success).toBe(false);
  });
});
