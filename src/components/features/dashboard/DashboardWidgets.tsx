"use client";

import Decimal from "decimal.js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
} from "@/components/ui/Table";
import {
  useBusinessInsights,
  useExpenseBreakdown,
  useRevenueExpenseTrend,
  useTodaysTransactions,
  useTopProducts,
} from "@/hooks/use-dashboard-widgets";
import { isPermissionDenied } from "@/services/api/api-error";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import type { AnalyticsRangeQueryParams, TrendBucket } from "@/types/analytics";
import { RevenueTrendChart } from "./RevenueTrendChart";
import { SalesVsExpensesChart } from "./SalesVsExpensesChart";

const SALES_VS_EXPENSES_DAYS = 7;

interface WidgetShellProps {
  title: string;
  subtitle?: string;
  isLoading: boolean;
  isError: boolean;
  /** The failure, if any: a permission refusal hides the card instead of showing an error. */
  error?: unknown;
  onRetry: () => void;
  skeletonHeight?: string;
  children: ReactNode;
}

/** Own loading skeleton, own error state with Retry: one widget failing never blocks the page. */
function WidgetShell({
  title,
  subtitle,
  isLoading,
  isError,
  error,
  onRetry,
  skeletonHeight = "h-24",
  children,
}: WidgetShellProps) {
  if (isError && isPermissionDenied(error)) return null;
  return (
    <Card>
      <CardHeader
        className={subtitle ? "flex-col items-start gap-1" : undefined}
      >
        <CardTitle>{title}</CardTitle>
        {subtitle && !isLoading && !isError ? (
          <p className="text-body-sm text-ink-muted">{subtitle}</p>
        ) : null}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div aria-busy="true" aria-live="polite">
            <Skeleton className={`${skeletonHeight} w-full`} />
          </div>
        ) : isError ? (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-body-sm text-ink-muted">
              This section could not be loaded.
            </p>
            <Button size="sm" variant="outline" onClick={onRetry}>
              Retry
            </Button>
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}

/** Display-only sum of a bucket series (money is calculated by the API, never here). */
const seriesTotal = (
  buckets: TrendBucket[],
  key: "grossRevenue" | "expenses",
): number =>
  buckets
    .reduce((sum, bucket) => sum.plus(bucket[key] ?? 0), new Decimal(0))
    .toNumber();

/** Keeps a server-supplied share inside the 0-100 range a progress bar accepts. */
const clampPercent = (value: number | null | undefined): number =>
  Math.min(100, Math.max(0, value ?? 0));

/** Decimal-string money to the number the chart and formatter props take; display boundary only. */
const toDisplayAmount = (value: string | null | undefined): number =>
  new Decimal(value ?? 0).toNumber();

/** One shared takeaway template, driven by changePct (spec 9A). */
export function revenueTakeaway(changePct: number | null): string {
  if (changePct === null) return "No earlier period to compare with yet.";
  if (changePct === 0)
    return "Revenue is unchanged compared with the previous period.";
  return `Revenue ${changePct > 0 ? "increased" : "decreased"} ${Math.abs(Math.round(changePct))}% compared with the previous period.`;
}

const STATUS_LABEL: Record<string, string> = {
  completed: "Completed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

const STATUS_TONE: Record<string, BadgeTone> = {
  completed: "success",
  partially_refunded: "warning",
  refunded: "info",
  cancelled: "danger",
};

export function TodaysTransactionsWidget() {
  const query = useTodaysTransactions();
  const router = useRouter();
  const rows = query.data ?? [];
  return (
    <WidgetShell
      title="Today's Transactions"
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => query.refetch()}
    >
      {rows.length === 0 ? (
        <p className="py-4 text-center text-body-sm text-ink-muted">
          No transactions yet today.
        </p>
      ) : (
        <>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeadCell>Date &amp; time</TableHeadCell>
                <TableHeadCell>Category</TableHeadCell>
                <TableHeadCell>Customer</TableHeadCell>
                <TableHeadCell>Status</TableHeadCell>
                <TableHeadCell className="text-right">Amount</TableHeadCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((txn) => {
                const cancelled = txn.status === "cancelled";
                return (
                  <TableRow
                    key={txn.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/transactions/${txn.id}`)}
                  >
                    <TableCell className="tabular text-ink-muted">
                      <Link
                        href={`/transactions/${txn.id}`}
                        className="hover:text-ink focus-visible:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {formatDateTime(txn.occurredAt)}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {txn.category?.name ?? "—"}
                      {txn.subcategory ? (
                        <span className="text-ink-muted">
                          {" "}
                          / {txn.subcategory.name}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {txn.customer?.name ?? txn.payeeName ?? "Walk-in"}
                    </TableCell>
                    <TableCell>
                      <Badge tone={STATUS_TONE[txn.status] ?? "neutral"}>
                        {STATUS_LABEL[txn.status] ?? txn.status}
                      </Badge>
                    </TableCell>
                    <TableCell
                      className={`tabular text-right font-semibold ${cancelled ? "text-danger" : ""}`}
                    >
                      {formatCurrency(txn.total)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="pt-3 text-right">
            <Link
              href="/transactions?date=today"
              className="text-body-sm font-medium text-brand"
            >
              Show more
            </Link>
          </div>
        </>
      )}
    </WidgetShell>
  );
}

/** One trends call feeds both charts. */
export function RevenueExpenseTrendWidgets() {
  const query = useRevenueExpenseTrend();
  const buckets = query.data?.buckets ?? [];
  const compare = query.data?.compareBuckets;
  const current = seriesTotal(buckets, "grossRevenue");
  const previous = compare ? seriesTotal(compare, "grossRevenue") : null;
  const changePct = previous
    ? ((current - previous) / Math.abs(previous)) * 100
    : null;
  const recent = buckets.slice(-SALES_VS_EXPENSES_DAYS);
  const retry = () => query.refetch();

  if (query.isError && isPermissionDenied(query.error)) return null;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <WidgetShell
        title="Revenue Trend"
        subtitle={revenueTakeaway(changePct)}
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={retry}
        skeletonHeight="h-[150px]"
      >
        <RevenueTrendChart
          data={buckets.map((b) => ({
            label: b.label,
            value: toDisplayAmount(b.grossRevenue),
          }))}
        />
      </WidgetShell>
      <WidgetShell
        title="Sales vs Expenses"
        subtitle={recent.length > 0 ? `Last ${recent.length} days` : undefined}
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={retry}
        skeletonHeight="h-[110px]"
      >
        <SalesVsExpensesChart
          data={recent.map((b) => ({
            label: b.label,
            sales: toDisplayAmount(b.grossRevenue),
            expenses: toDisplayAmount(b.expenses),
          }))}
        />
      </WidgetShell>
    </div>
  );
}

export function TopProductsWidget({ range }: { range?: AnalyticsRangeQueryParams }) {
  const query = useTopProducts(range);
  const rows = query.data?.rows ?? [];
  return (
    <WidgetShell
      title="Top Products"
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => query.refetch()}
    >
      {rows.length === 0 ? (
        <p className="text-body-sm text-ink-muted">
          No sales recorded {range ? "in this period" : "this month"}.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map((row) => (
            <div
              key={row.item.id ?? "unassigned"}
              className="flex items-center justify-between text-body-sm"
            >
              <span className="text-ink">{row.item.name}</span>
              <span className="tabular font-semibold text-ink">
                {formatCurrency(row.netRevenue)}
              </span>
            </div>
          ))}
        </div>
      )}
    </WidgetShell>
  );
}

export function ExpenseBreakdownWidget() {
  const query = useExpenseBreakdown();
  const rows = query.data?.rows ?? [];
  return (
    <WidgetShell
      title="Expense Breakdown"
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => query.refetch()}
    >
      {rows.length === 0 ? (
        <p className="text-body-sm text-ink-muted">
          No expenses recorded this month.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map((row) => (
            <div key={row.key ?? row.label} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-body-sm">
                <span className="text-ink">{row.label}</span>
                <span className="tabular font-semibold text-ink">
                  {formatCurrency(row.value)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={`${row.label} share of expenses`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={clampPercent(row.sharePct)}
                className="h-1.5 w-full rounded-full bg-surface-100"
              >
                <div
                  className="h-1.5 rounded-full bg-brand"
                  style={{ width: `${clampPercent(row.sharePct)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </WidgetShell>
  );
}

const TONE_COLOR = {
  neutral: "var(--brand)",
  positive: "var(--success)",
  warning: "var(--danger)",
  info: "var(--brand)",
} as const;

export function BusinessInsightsWidget({ range }: { range?: AnalyticsRangeQueryParams }) {
  const query = useBusinessInsights(range);
  const entries = query.data
    ? [...query.data.insights, ...query.data.opportunities]
    : [];
  return (
    <WidgetShell
      title="Business Insights"
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => query.refetch()}
    >
      {query.data?.insufficientData ? (
        <p className="text-body-sm text-ink-muted">Not enough data yet.</p>
      ) : entries.length === 0 ? (
        <p className="text-body-sm text-ink-muted">
          No notable changes {range ? "in this period" : "this month"}.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {entries.map((entry) => (
            <div
              key={`${entry.id}-${String(entry.metric["itemId"] ?? "")}`}
              className="flex items-start gap-3"
            >
              <span
                className="mt-1.5 size-2 shrink-0 rounded-full"
                style={{ background: TONE_COLOR[entry.tone] }}
              />
              <p className="text-body-sm text-ink-muted">{entry.message}</p>
            </div>
          ))}
        </div>
      )}
    </WidgetShell>
  );
}
