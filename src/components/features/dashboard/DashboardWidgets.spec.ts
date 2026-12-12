import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface QueryState {
  data?: unknown;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

const hooks = vi.hoisted(() => ({
  todays: vi.fn(),
  trend: vi.fn(),
  top: vi.fn(),
  expense: vi.fn(),
  insights: vi.fn(),
}));

vi.mock('@/hooks/use-dashboard-widgets', () => ({
  useTodaysTransactions: hooks.todays,
  useRevenueExpenseTrend: hooks.trend,
  useTopProducts: hooks.top,
  useExpenseBreakdown: hooks.expense,
  useBusinessInsights: hooks.insights,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./RevenueTrendChart', () => ({
  RevenueTrendChart: ({ data }: { data: unknown[] }) =>
    createElement('div', { 'data-chart': 'revenue' }, `points:${data.length}`),
}));
vi.mock('./SalesVsExpensesChart', () => ({
  SalesVsExpensesChart: ({ data }: { data: unknown[] }) =>
    createElement('div', { 'data-chart': 'sales' }, `points:${data.length}`),
}));

import {
  BusinessInsightsWidget,
  ExpenseBreakdownWidget,
  RevenueExpenseTrendWidgets,
  TodaysTransactionsWidget,
  TopProductsWidget,
  revenueTakeaway,
} from './DashboardWidgets';

const state = (over: Partial<QueryState> = {}): QueryState => ({
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
  ...over,
});

const html = (element: ReactElement) => renderToStaticMarkup(element);

const bucket = (label: string, grossRevenue: string, expenses = '0') => ({
  start: label,
  label,
  grossRevenue,
  expenses,
});

describe('revenueTakeaway', () => {
  it('says there is nothing to compare when change is null', () => {
    expect(revenueTakeaway(null)).toBe('No earlier period to compare with yet.');
  });

  it('says revenue is unchanged when change is zero', () => {
    expect(revenueTakeaway(0)).toBe('Revenue is unchanged compared with the previous period.');
  });

  it('reports an increase with a rounded percentage', () => {
    expect(revenueTakeaway(12.4)).toBe('Revenue increased 12% compared with the previous period.');
  });

  it('reports a decrease with an absolute rounded percentage', () => {
    expect(revenueTakeaway(-7.6)).toBe('Revenue decreased 8% compared with the previous period.');
  });
});

describe('TodaysTransactionsWidget', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders a skeleton while loading', () => {
    hooks.todays.mockReturnValue(state({ isLoading: true }));

    const out = html(createElement(TodaysTransactionsWidget));

    expect(out).not.toContain('No transactions yet today.');
    expect(out).not.toContain('role="alert"');
  });

  it('renders an alert with Retry on error', () => {
    hooks.todays.mockReturnValue(state({ isError: true }));

    const out = html(createElement(TodaysTransactionsWidget));

    expect(out).toContain('role="alert"');
    expect(out).toContain('This section could not be loaded.');
    expect(out).toContain('Retry');
  });

  it('renders the empty message when there are no rows', () => {
    hooks.todays.mockReturnValue(state({ data: [] }));

    expect(html(createElement(TodaysTransactionsWidget))).toContain('No transactions yet today.');
  });

  it('renders the customer, category / subcategory and a show-more link', () => {
    hooks.todays.mockReturnValue(
      state({
        data: [
          {
            id: 't1',
            type: 'income',
            occurredAt: '2026-12-11T10:00:00Z',
            total: '1500.00',
            category: { id: 'c1', name: 'Beverages' },
            subcategory: { id: 's1', name: 'Tea' },
            customer: { id: 'u1', name: 'Asha' },
            payeeName: null,
          },
        ],
      }),
    );

    const out = html(createElement(TodaysTransactionsWidget));

    expect(out).toContain('Asha');
    expect(out).toContain('Beverages');
    expect(out).toContain('Tea');
    expect(out).toContain('/transactions?date=today');
  });

  it('falls back to the payee name when there is no customer', () => {
    hooks.todays.mockReturnValue(
      state({
        data: [
          {
            id: 't2',
            type: 'expense',
            occurredAt: '2026-12-11T10:00:00Z',
            total: '200',
            category: null,
            customer: null,
            payeeName: 'Landlord',
          },
        ],
      }),
    );

    expect(html(createElement(TodaysTransactionsWidget))).toContain('Landlord');
  });

  it('falls back to Walk-in when there is no customer or payee', () => {
    hooks.todays.mockReturnValue(
      state({
        data: [
          {
            id: 't3',
            type: 'income',
            occurredAt: '2026-12-11T10:00:00Z',
            total: '10',
            category: null,
            customer: null,
            payeeName: null,
          },
        ],
      }),
    );

    expect(html(createElement(TodaysTransactionsWidget))).toContain('Walk-in');
  });
});

describe('RevenueExpenseTrendWidgets', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders both charts with a comparison takeaway', () => {
    hooks.trend.mockReturnValue(
      state({
        data: {
          granularity: 'day',
          buckets: [bucket('a', '150'), bucket('b', '150')],
          compareBuckets: [bucket('p', '100'), bucket('q', '100')],
        },
      }),
    );

    const out = html(createElement(RevenueExpenseTrendWidgets));

    expect(out).toContain('Revenue Trend');
    expect(out).toContain('Sales vs Expenses');
    expect(out).toContain('Revenue increased 50% compared with the previous period.');
    expect(out).toContain('data-chart="revenue"');
    expect(out).toContain('data-chart="sales"');
  });

  it('shows no earlier period when there are no compare buckets', () => {
    hooks.trend.mockReturnValue(
      state({ data: { granularity: 'day', buckets: [bucket('a', '10')] } }),
    );

    expect(html(createElement(RevenueExpenseTrendWidgets))).toContain(
      'No earlier period to compare with yet.',
    );
  });

  it('shows no earlier period when the previous total is zero', () => {
    hooks.trend.mockReturnValue(
      state({
        data: {
          granularity: 'day',
          buckets: [bucket('a', '10')],
          compareBuckets: [bucket('p', '0')],
        },
      }),
    );

    expect(html(createElement(RevenueExpenseTrendWidgets))).toContain(
      'No earlier period to compare with yet.',
    );
  });

  it('limits Sales vs Expenses to the last seven buckets', () => {
    const buckets = Array.from({ length: 10 }, (_, i) => bucket(`d${i}`, '1'));
    hooks.trend.mockReturnValue(state({ data: { granularity: 'day', buckets } }));

    const out = html(createElement(RevenueExpenseTrendWidgets));

    expect(out).toContain('Last 7 days');
    expect(out).toContain('points:7');
    expect(out).toContain('points:10');
  });

  it('renders an alert in both widgets on error', () => {
    hooks.trend.mockReturnValue(state({ isError: true }));

    const out = html(createElement(RevenueExpenseTrendWidgets));

    expect(out.split('role="alert"').length - 1).toBe(2);
    expect(out).not.toContain('data-chart');
  });

  it('renders no chart while loading', () => {
    hooks.trend.mockReturnValue(state({ isLoading: true }));

    const out = html(createElement(RevenueExpenseTrendWidgets));

    expect(out).not.toContain('data-chart');
    expect(out).not.toContain('role="alert"');
  });
});

describe('TopProductsWidget', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders an alert on error', () => {
    hooks.top.mockReturnValue(state({ isError: true }));

    expect(html(createElement(TopProductsWidget))).toContain('role="alert"');
  });

  it('renders the empty message when there are no rows', () => {
    hooks.top.mockReturnValue(state({ data: { rows: [], meta: {} } }));

    expect(html(createElement(TopProductsWidget))).toContain('No sales recorded this month.');
  });

  it('renders product names with formatted revenue', () => {
    hooks.top.mockReturnValue(
      state({
        data: {
          rows: [{ item: { id: 'i1', name: 'Masala Tea' }, netRevenue: '2500.00' }],
          meta: {},
        },
      }),
    );

    const out = html(createElement(TopProductsWidget));

    expect(out).toContain('Masala Tea');
    expect(out).toContain('2,500');
  });

  it('renders an unassigned item row that has no id', () => {
    hooks.top.mockReturnValue(
      state({
        data: { rows: [{ item: { id: null, name: 'Unassigned' }, netRevenue: '5' }], meta: {} },
      }),
    );

    expect(html(createElement(TopProductsWidget))).toContain('Unassigned');
  });
});

describe('ExpenseBreakdownWidget', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders an alert on error', () => {
    hooks.expense.mockReturnValue(state({ isError: true }));

    expect(html(createElement(ExpenseBreakdownWidget))).toContain('role="alert"');
  });

  it('renders the empty message when there are no rows', () => {
    hooks.expense.mockReturnValue(state({ data: { rows: [] } }));

    expect(html(createElement(ExpenseBreakdownWidget))).toContain(
      'No expenses recorded this month.',
    );
  });

  it('renders label, amount and share bar width', () => {
    hooks.expense.mockReturnValue(
      state({ data: { rows: [{ key: 'k1', label: 'Rent', value: '8000', sharePct: 40 }] } }),
    );

    const out = html(createElement(ExpenseBreakdownWidget));

    expect(out).toContain('Rent');
    expect(out).toContain('8,000');
    expect(out).toContain('width:40%');
  });

  it('renders a zero-width bar when the share is null', () => {
    hooks.expense.mockReturnValue(
      state({ data: { rows: [{ key: null, label: 'Other', value: '1', sharePct: null }] } }),
    );

    expect(html(createElement(ExpenseBreakdownWidget))).toContain('width:0%');
  });
});

describe('BusinessInsightsWidget', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const entry = (id: string, message: string, tone = 'positive') => ({
    id,
    kind: 'insight',
    tone,
    message,
    metric: {},
  });

  it('renders an alert on error', () => {
    hooks.insights.mockReturnValue(state({ isError: true }));

    expect(html(createElement(BusinessInsightsWidget))).toContain('role="alert"');
  });

  it('renders the insufficient data message', () => {
    hooks.insights.mockReturnValue(
      state({ data: { insufficientData: true, insights: [], opportunities: [] } }),
    );

    expect(html(createElement(BusinessInsightsWidget))).toContain('Not enough data yet.');
  });

  it('renders the empty message when there are no entries', () => {
    hooks.insights.mockReturnValue(
      state({ data: { insufficientData: false, insights: [], opportunities: [] } }),
    );

    expect(html(createElement(BusinessInsightsWidget))).toContain('No notable changes this month.');
  });

  it('renders insights followed by opportunities', () => {
    hooks.insights.mockReturnValue(
      state({
        data: {
          insufficientData: false,
          insights: [entry('a', 'Sales are up')],
          opportunities: [entry('b', 'Restock tea', 'warning')],
        },
      }),
    );

    const out = html(createElement(BusinessInsightsWidget));

    expect(out.indexOf('Sales are up')).toBeGreaterThan(-1);
    expect(out.indexOf('Restock tea')).toBeGreaterThan(out.indexOf('Sales are up'));
  });
});
