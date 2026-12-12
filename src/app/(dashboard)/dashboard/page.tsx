'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { KpiCard } from '@/components/features/dashboard/KpiCard';
import {
  BusinessInsightsWidget,
  ExpenseBreakdownWidget,
  RevenueExpenseTrendWidgets,
  TodaysTransactionsWidget,
  TopProductsWidget,
} from '@/components/features/dashboard/DashboardWidgets';
import { summaryToKpis } from '@/components/features/dashboard/kpis';
import { useDashboardSummary } from '@/hooks/use-dashboard-widgets';
import { useCan } from '@/hooks/use-can';
import { useHydrated } from '@/hooks/use-hydrated';
import { AddTransactionModal } from '@/components/features/transactions/AddTransactionModal';
import { isPermissionDenied } from '@/services/api/api-error';
import { useAuthStore } from '@/stores/auth-store';

// Mirrors the API: the headline figures need BOTH keys (canSeeFinancials), the transaction list
// either view key, and every analytics widget analytics:view. Display only; the API still checks.
const CAN_CREATE_TRANSACTION = 'transaction:create';
const CAN_SEE_TRANSACTIONS = 'transaction:view_own|transaction:view_all';
const CAN_SEE_ANALYTICS = 'analytics:view';
const CAN_SEE_ALL_TRANSACTIONS = 'transaction:view_all';
// One per headline card (sales, income, expenses, profit).
const KPI_SKELETON_KEYS = ['sales', 'income', 'expenses', 'profit'] as const;

/** Greeting that follows the viewer's local hour. */
function greeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardPage() {
  const can = useCan();
  const isHydrated = useHydrated();
  const canCreate = can(CAN_CREATE_TRANSACTION);
  const canSeeTransactions = can(CAN_SEE_TRANSACTIONS);
  const canSeeAnalytics = can(CAN_SEE_ANALYTICS);
  const canSeeKpis = canSeeAnalytics && can(CAN_SEE_ALL_TRANSACTIONS);
  // Not before hydration: permissions are unknown then, and the message would flash.
  const hasNothing = isHydrated && !canSeeKpis && !canSeeTransactions && !canSeeAnalytics;
  const { data, isLoading, isError, error, refetch } = useDashboardSummary({ enabled: canSeeKpis });
  // The API can still refuse (the permission rules may change before this screen does): hide, don't error.
  const showKpis = canSeeKpis && !(isError && isPermissionDenied(error));
  const [addOpen, setAddOpen] = useState(false);
  const user = useAuthStore(s => s.user);

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${user?.name.split(' ')[0] ?? 'Admin'}`}
        description="Manage your printing press operations with live insights."
        action={
          canCreate ? (
            <Button leftIcon={<Plus className="size-4" />} onClick={() => setAddOpen(true)}>
              Add Transaction
            </Button>
          ) : undefined
        }
      />

      {showKpis && (
        <div className="flex flex-wrap gap-4">
          {isError ? (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p className="text-body-sm text-ink-muted">Today&apos;s figures could not be loaded.</p>
              <Button size="sm" variant="outline" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : isLoading || !data ? (
            KPI_SKELETON_KEYS.map(key => <SkeletonCard key={key} />)
          ) : (
            summaryToKpis(data).map(kpi => <KpiCard key={kpi.label} {...kpi} />)
          )}
        </div>
      )}

      {canSeeTransactions && <TodaysTransactionsWidget />}

      {canSeeAnalytics && (
        <>
          <RevenueExpenseTrendWidgets />

          <div className="grid gap-4 lg:grid-cols-3">
            <TopProductsWidget />
            <ExpenseBreakdownWidget />
            <BusinessInsightsWidget />
          </div>
        </>
      )}

      {hasNothing && (
        <p className="py-16 text-center text-body-sm text-ink-muted">
          There is nothing to show here for your access yet. Ask an admin if you need more.
        </p>
      )}

      {canCreate && <AddTransactionModal open={addOpen} onClose={() => setAddOpen(false)} />}
    </>
  );
}
