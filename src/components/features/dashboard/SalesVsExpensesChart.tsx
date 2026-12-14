import type { SalesExpensePoint } from "@/types";
import { cn } from "@/lib/utils";

/** Beyond this many bars, columns get tighter and most labels give way to ticks (else they crowd and wrap). */
const DENSE_THRESHOLD = 14;
const MAX_VISIBLE_LABELS = 10;

export function SalesVsExpensesChart({ data }: { data: SalesExpensePoint[] }) {
  const max = Math.max(...data.flatMap((d) => [d.sales, d.expenses]), 1);
  const dense = data.length > DENSE_THRESHOLD;
  const labelStep = Math.max(1, Math.ceil(data.length / MAX_VISIBLE_LABELS));

  return (
    <div
      className={cn("flex h-[110px] w-full items-end", dense ? "gap-1" : "gap-2")}
      role="img"
      aria-label={`Sales versus expenses by period: ${data
        .map((d) => `${d.label} — sales ${d.sales}, expenses ${d.expenses}`)
        .join("; ")}`}
    >
      {data.map((d, i) => {
        const showLabel = !dense || i % labelStep === 0 || i === data.length - 1;
        return (
          <div key={d.label} className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <div className={cn("flex h-20 items-end", dense ? "gap-0.5" : "gap-1")}>
              <div
                className={cn("rounded-t-[3px] bg-brand", dense ? "w-1.5" : "w-3.5")}
                style={{ height: `${Math.max(6, (d.sales / max) * 80)}px` }}
                title={`${d.label} — Sales: ${d.sales}`}
              />
              <div
                className={cn("rounded-t-[3px] bg-border-strong", dense ? "w-1.5" : "w-3.5")}
                style={{ height: `${Math.max(6, (d.expenses / max) * 80)}px` }}
                title={`${d.label} — Expenses: ${d.expenses}`}
              />
            </div>
            <p
              className={cn(
                "whitespace-nowrap text-caption text-ink-muted",
                !showLabel && "invisible",
              )}
              aria-hidden
            >
              {d.label}
            </p>
          </div>
        );
      })}
    </div>
  );
}
