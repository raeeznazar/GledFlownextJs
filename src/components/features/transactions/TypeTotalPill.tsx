import { TrendingDown, TrendingUp } from "lucide-react";
import type { TypeTotal } from "@/types";
import { cn, formatCurrencyExact } from "@/lib/utils";

interface TypeTotalPillProps {
  total: TypeTotal;
  /** The selected category's name, when one is chosen. */
  categoryName?: string;
}

const KIND = {
  income: { word: "income", Icon: TrendingUp, tone: "text-success", tile: "bg-success-bg" },
  expense: { word: "expense", Icon: TrendingDown, tone: "text-warning", tile: "bg-warning-bg" },
} as const;

/** A compact total for the current filters (income, or expense when filtered to expenses). */
export function TypeTotalPill({ total, categoryName }: TypeTotalPillProps) {
  const { word, Icon, tone, tile } = KIND[total.type];
  const label = categoryName ? `${word} · ${categoryName}` : `Total ${word}`;
  return (
    <div
      className="flex h-10 items-center gap-2 rounded-[var(--radius-md)] border border-border bg-card px-3 shadow-sm"
      title="Net of refunds. Follows your filters."
      aria-live="polite"
    >
      <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md", tile, tone)}>
        <Icon className="size-3.5" aria-hidden />
      </span>
      <span className="max-w-[140px] truncate text-caption capitalize text-ink-muted">{label}</span>
      <span className={cn("tabular text-body-sm font-semibold", tone)}>
        {formatCurrencyExact(total.amount)}
      </span>
    </div>
  );
}
