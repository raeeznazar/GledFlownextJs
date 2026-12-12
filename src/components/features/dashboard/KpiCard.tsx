import { Badge } from "@/components/ui/Badge";
import { formatCurrency } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: number | null;
}) {
  const positive = change !== null && change >= 0;
  return (
    <div className="flex min-w-[200px] flex-1 flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-6 shadow-sm transition-[transform,box-shadow] duration-200 ease-[var(--ease-out)] hover:-translate-y-0.5 hover:shadow-md">
      <p className="text-label text-ink-muted">{label}</p>
      <div className="flex flex-col items-start gap-2">
        <p className="tabular text-[30px] font-semibold leading-9 tracking-[-0.03em] text-ink whitespace-nowrap">{formatCurrency(value)}</p>
        {change === null ? (
          <Badge tone="neutral" className="shrink-0">
            No change data
          </Badge>
        ) : (
          <Badge tone={positive ? "success" : "danger"} className="shrink-0">
            {positive ? "+" : ""}
            {change}%
          </Badge>
        )}
      </div>
    </div>
  );
}
