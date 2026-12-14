'use client';

import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  averageOrderValue,
  toAmount,
  toRevenuePoints,
} from '@/components/features/analytics/analytics-view';
import { subtitleFor } from '@/components/features/analytics/date-range-options';
import { useAnalyticsRangeFilter } from '@/components/features/analytics/use-analytics-range-filter';
import { RevenueTrendChart } from '@/components/features/dashboard/RevenueTrendChart';
import { useAnalyticsSummaryRange, useTopCustomers, useTrendRange } from '@/hooks/use-analytics';
import { formatCurrency } from '@/lib/utils';

/** Shown instead of a section's figures while a custom range is picked but not yet complete. */
function PickRangeNotice() {
  return (
    <p className="text-body-sm text-ink-muted">Pick both a start and an end date to see this.</p>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-2 p-5">
        <p className="text-body-sm font-medium text-ink-muted">{label}</p>
        <p className="tabular text-h2 text-ink">{value}</p>
      </CardContent>
    </Card>
  );
}

function RetryNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-body-sm text-ink-muted">{message}</p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export default function SalesAnalyticsPage() {
  const { result, control } = useAnalyticsRangeFilter();

  const summary = useAnalyticsSummaryRange(result.params);
  const trend = useTrendRange(result.params, result.granularity);
  const customers = useTopCustomers();
  const metrics = summary.data?.metrics;
  const topCustomers = (customers.data ?? []).filter(row => row.stats);
  const maxSpent = Math.max(...topCustomers.map(row => toAmount(row.stats?.totalPurchases)), 1);

  return (
    <>
      <PageHeader
        title="Sales Analytics"
        description={`Track and analyze your sales and top customers for ${result.periodLabel}.`}
        action={control}
      />

      {result.params === null ? (
        <PickRangeNotice />
      ) : summary.isError ? (
        <RetryNotice
          message="Sales figures could not be loaded."
          onRetry={() => summary.refetch()}
        />
      ) : summary.isLoading || !metrics ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label="Total Sales"
            value={formatCurrency(toAmount(metrics.grossRevenue?.value))}
          />
          <StatCard label="Total Orders" value={String(metrics.incomeCount?.value ?? 0)} />
          <StatCard
            label="Avg. Order Value"
            value={formatCurrency(averageOrderValue(metrics.grossRevenue, metrics.incomeCount))}
          />
        </div>
      )}

      <Card>
        <CardHeader className="flex-col items-start gap-1">
          <CardTitle>Sales over time</CardTitle>
          <p className="text-body-sm text-ink-muted">
            {subtitleFor(result.granularity, result.periodLabel)}
          </p>
        </CardHeader>
        <CardContent>
          {result.params === null ? (
            <PickRangeNotice />
          ) : trend.isError ? (
            <RetryNotice
              message="This chart could not be loaded."
              onRetry={() => trend.refetch()}
            />
          ) : trend.isLoading || !trend.data ? (
            <Skeleton className="h-[160px] w-full" />
          ) : (
            <div className="h-[160px] w-full">
              <RevenueTrendChart data={toRevenuePoints(trend.data.buckets)} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-1">
          <CardTitle>Top Customers</CardTitle>
          <p className="text-body-sm text-ink-muted">By total purchases, all time.</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {customers.isError ? (
            <RetryNotice
              message="Customers could not be loaded."
              onRetry={() => customers.refetch()}
            />
          ) : customers.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : topCustomers.length === 0 ? (
            <p className="text-body-sm text-ink-muted">No customer purchases yet.</p>
          ) : (
            topCustomers.map(row => (
              <div key={row.id} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-body-sm">
                  <span className="font-medium text-ink">{row.name}</span>
                  <span className="tabular font-semibold text-ink">
                    {formatCurrency(toAmount(row.stats?.totalPurchases))} ·{' '}
                    {row.stats?.transactionCount ?? 0} orders
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-200">
                  <div
                    className="h-full rounded-full bg-brand"
                    style={{
                      width: `${Math.max(4, (toAmount(row.stats?.totalPurchases) / maxSpent) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </>
  );
}
