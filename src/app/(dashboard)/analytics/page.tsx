'use client';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  marginPointChange,
  toAmount,
  toSalesExpensePoints,
} from '@/components/features/analytics/analytics-view';
import { subtitleFor } from '@/components/features/analytics/date-range-options';
import { useAnalyticsRangeFilter } from '@/components/features/analytics/use-analytics-range-filter';
import {
  BusinessInsightsWidget,
  TopProductsWidget,
} from '@/components/features/dashboard/DashboardWidgets';
import { SalesVsExpensesChart } from '@/components/features/dashboard/SalesVsExpensesChart';
import { useAnalyticsSummaryRange, useTrendRange } from '@/hooks/use-analytics';
import { formatCurrency } from '@/lib/utils';

/** Shown instead of a section's figures while a custom range is picked but not yet complete. */
function PickRangeNotice() {
  return (
    <p className="text-body-sm text-ink-muted">Pick both a start and an end date to see this.</p>
  );
}

/** Change versus the previous period; nothing is shown when there is no baseline. */
function ChangeBadge({ value, suffix = '%' }: { value: number | null; suffix?: string }) {
  if (value === null) {
    return null;
  }
  const up = value >= 0;
  return (
    <Badge tone={up ? 'success' : 'danger'}>
      {up ? '↑' : '↓'} {Math.abs(value)}
      {suffix}
    </Badge>
  );
}

function StatCard({
  label,
  value,
  change,
  suffix,
}: {
  label: string;
  value: string;
  change: number | null;
  suffix?: string;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-2 p-5">
        <p className="text-body-sm font-medium text-ink-muted">{label}</p>
        <div className="flex items-baseline justify-between">
          <p className="tabular text-h2 text-ink">{value}</p>
          <ChangeBadge value={change} suffix={suffix} />
        </div>
      </CardContent>
    </Card>
  );
}

export default function AnalyticsOverviewPage() {
  const { result, control } = useAnalyticsRangeFilter();
  const widgetRange = result.params ?? undefined;

  const summary = useAnalyticsSummaryRange(result.params);
  const trend = useTrendRange(result.params, result.granularity);
  const metrics = summary.data?.metrics;

  return (
    <>
      <PageHeader
        title="Analytics"
        description={`Profitability for ${result.periodLabel} compared with the previous period.`}
        action={control}
      />

      {result.params === null ? (
        <PickRangeNotice />
      ) : summary.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-body-sm text-ink-muted">Analytics could not be loaded.</p>
          <Button size="sm" variant="outline" onClick={() => summary.refetch()}>
            Retry
          </Button>
        </div>
      ) : summary.isLoading || !metrics ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Revenue"
            value={formatCurrency(toAmount(metrics.grossRevenue?.value))}
            change={metrics.grossRevenue?.changePct ?? null}
          />
          <StatCard
            label="Expenses"
            value={formatCurrency(toAmount(metrics.expenses?.value))}
            change={metrics.expenses?.changePct ?? null}
          />
          <StatCard
            label="Profit"
            value={formatCurrency(toAmount(metrics.profit?.value))}
            change={metrics.profit?.changePct ?? null}
          />
          <StatCard
            label="Margin"
            value={
              metrics.margin?.value === null || !metrics.margin ? '—' : `${metrics.margin.value}%`
            }
            change={marginPointChange(metrics.margin)}
            suffix="pts"
          />
        </div>
      )}

      <Card>
        <CardHeader className="flex-col items-start gap-1">
          <CardTitle>Revenue vs Expenses</CardTitle>
          <p className="text-body-sm text-ink-muted">
            {subtitleFor(result.granularity, result.periodLabel)}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {result.params === null ? (
            <PickRangeNotice />
          ) : trend.isError ? (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p className="text-body-sm text-ink-muted">This chart could not be loaded.</p>
              <Button size="sm" variant="outline" onClick={() => trend.refetch()}>
                Retry
              </Button>
            </div>
          ) : trend.isLoading || !trend.data ? (
            <Skeleton className="h-[110px] w-full" />
          ) : (
            <SalesVsExpensesChart data={toSalesExpensePoints(trend.data.buckets)} />
          )}
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[var(--radius-sm)] bg-brand" />
              <span className="text-caption text-ink-muted">Revenue</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[var(--radius-sm)] bg-border-strong" />
              <span className="text-caption text-ink-muted">Expenses</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TopProductsWidget range={widgetRange} />
        <BusinessInsightsWidget range={widgetRange} />
      </div>
    </>
  );
}
