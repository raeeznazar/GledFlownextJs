import type { IReportDocument } from './types';

/** Shared test document (money as strings, one negative amount, one injection-looking name). */
export const sampleReport: IReportDocument = {
  reportType: 'expense',
  title: 'Expense Report',
  business: { name: 'Gled Prints', currency: 'INR' },
  range: { from: '2026-09-01', to: '2026-09-23', label: 'This month' },
  compareRange: { from: '2026-08-01', to: '2026-08-23', mode: 'previous_period' },
  granularity: 'day',
  generatedAt: '2026-09-23T11:10:00+05:30',
  generatedBy: { id: 'u1', name: 'Owner' },
  summary: {
    expenses: { value: '158900.00', previous: '130200.00', changePct: 22.04, direction: 'up' },
    averageDailyExpense: '6908.70',
    largestExpense: { amount: '42000.00', category: 'Rent', occurredOn: '2026-09-05' },
  },
  sections: [
    {
      key: 'byCategory',
      title: 'Expenses by category',
      columns: ['Category', 'Amount', 'Share %', 'Change %'],
      rows: [
        ['Paper', '61200.00', 38.5, 22.2],
        ['=HYPERLINK("x")', '-10.50', null, null],
      ],
    },
    {
      key: 'series',
      title: 'Expenses over time',
      columns: ['Period', 'Amount'],
      rows: [['2026-09-01', '4100.00']],
    },
  ],
};
