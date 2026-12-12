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
import { AddTransactionModal } from '@/components/features/transactions/AddTransactionModal';
import { useAuthStore } from '@/stores/auth-store';

/** Greeting that follows the viewer's local hour. */
function greeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardPage() {
  const { data, isLoading, isError, refetch } = useDashboardSummary();
  const [addOpen, setAddOpen] = useState(false);
  const user = useAuthStore(s => s.user);

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${user?.name.split(' ')[0] ?? 'Admin'}`}
        description="Manage your printing press operations with live insights."
        action={
          <Button leftIcon={<Plus className="size-4" />} onClick={() => setAddOpen(true)}>
            Add Transaction
          </Button>
        }
      />

      <div className="flex flex-wrap gap-4">
        {isError ? (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-body-sm text-ink-muted">Today&apos;s figures could not be loaded.</p>
            <Button size="sm" variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : isLoading || !data ? (
          Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
        ) : (
          summaryToKpis(data).map(kpi => <KpiCard key={kpi.label} {...kpi} />)
        )}
      </div>

      <TodaysTransactionsWidget />

      <RevenueExpenseTrendWidgets />

      <div className="grid gap-4 lg:grid-cols-3">
        <TopProductsWidget />
        <ExpenseBreakdownWidget />
        <BusinessInsightsWidget />
      </div>

      <AddTransactionModal open={addOpen} onClose={() => setAddOpen(false)} />
    </>
  );
}
