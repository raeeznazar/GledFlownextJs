import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({ useTransaction: vi.fn(), can: vi.fn() }));

vi.mock('@/hooks/use-transactions', () => ({
  useTransaction: hooks.useTransaction,
  useDeleteTransaction: () => ({ mutate: vi.fn() }),
}));
vi.mock('@/hooks/use-can', () => ({ useCan: () => hooks.can }));

import { TransactionDetails } from './TransactionDetails';

const detail = {
  id: 't1',
  referenceNo: 'TXN-001',
  type: 'income',
  status: 'completed',
  occurredAt: '2026-12-11T10:00:00+05:30',
  category: { id: 'c1', name: 'Printing' },
  subcategory: { id: 's1', name: 'Photostat' },
  item: null,
  customer: { id: 'u1', name: 'Asha' },
  payeeName: null,
  quantity: '2',
  unitPrice: '50.00',
  subtotal: '100.00',
  discountAmount: '0.00',
  total: '100.00',
  paymentMethod: { id: 'p1', name: 'Cash' },
  reason: null,
  remarks: 'Rush job',
  printBill: true,
  recordedBy: { id: 'r1', name: 'Staff' },
  createdAt: '2026-12-11T10:00:00+05:30',
  updatedAt: '2026-12-11T10:00:00+05:30',
  updatedBy: null,
  editCount: 0,
  version: 1,
  refundSummary: { refundedAmount: '0.00', refundableAmount: '100.00' },
  refunds: [],
  originalTransaction: null,
  cancellation: null,
  allowedActions: ['refund'],
};

const render = (id: string): string =>
  renderToStaticMarkup(createElement(TransactionDetails, { transactionId: id, onBack: vi.fn() }));

describe('TransactionDetails', () => {
  beforeEach(() => {
    hooks.useTransaction.mockReset();
    hooks.can.mockReset().mockReturnValue(true);
  });

  it('shows a retry state when loading fails', () => {
    hooks.useTransaction.mockReturnValue({ isLoading: false, isError: true, refetch: vi.fn() });
    expect(render('t1')).toContain('Could not load this transaction.');
  });

  it('shows the transaction fields and an enabled Refund button', () => {
    hooks.useTransaction.mockReturnValue({ data: detail, isLoading: false, isError: false });
    const out = render('t1');
    expect(out).toContain('TXN-001');
    expect(out).toContain('Photostat');
    expect(out).toContain('Rush job');
    expect(out).toContain('Refund</button>');
    expect(out).not.toContain('disabled=""');
  });

  it('hides Refund when the action is not allowed', () => {
    hooks.useTransaction.mockReturnValue({
      data: { ...detail, allowedActions: [] },
      isLoading: false,
      isError: false,
    });
    expect(render('t1')).not.toContain('Refund</button>');
  });

  it('shows Cancel only when the API allows it and the caller has the permission', () => {
    hooks.useTransaction.mockReturnValue({
      data: { ...detail, allowedActions: ['edit', 'cancel', 'refund'] },
      isLoading: false,
      isError: false,
    });
    expect(render('t1')).toContain('Cancel transaction</button>');

    hooks.useTransaction.mockReturnValue({ data: detail, isLoading: false, isError: false });
    expect(render('t1')).not.toContain('Cancel transaction</button>');

    hooks.useTransaction.mockReturnValue({
      data: { ...detail, allowedActions: ['cancel'] },
      isLoading: false,
      isError: false,
    });
    hooks.can.mockImplementation((requirement: string) => requirement !== 'transaction:cancel_own|transaction:cancel_all');
    expect(render('t1')).not.toContain('Cancel transaction</button>');
  });

  it('hides Refund without the transaction:refund permission', () => {
    hooks.can.mockImplementation((requirement: string) => requirement !== 'transaction:refund');
    hooks.useTransaction.mockReturnValue({ data: detail, isLoading: false, isError: false });
    const out = render('t1');
    expect(out).not.toContain('Refund</button>');
    expect(out).toContain('TXN-001');
  });
});
