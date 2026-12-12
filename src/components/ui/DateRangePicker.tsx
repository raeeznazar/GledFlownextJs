"use client";

import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { CalendarIcon, X } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn, formatDate } from "@/lib/utils";

export interface DayRange {
  /** `YYYY-MM-DD`, or undefined when open-ended. */
  from?: string;
  to?: string;
}

export interface DateRangePickerProps {
  value: DayRange;
  onChange: (value: DayRange) => void;
  placeholder?: string;
  className?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function toDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Local-time parse; `new Date("YYYY-MM-DD")` would be UTC and can shift the day.
function parseDay(value?: string): Date | undefined {
  if (!value) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : undefined;
}

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

const PRESETS: { label: string; range: () => DateRange }[] = [
  { label: "Today", range: () => ({ from: new Date(), to: new Date() }) },
  { label: "Yesterday", range: () => ({ from: daysAgo(1), to: daysAgo(1) }) },
  { label: "Last 7 days", range: () => ({ from: daysAgo(6), to: new Date() }) },
  { label: "Last 30 days", range: () => ({ from: daysAgo(29), to: new Date() }) },
  {
    label: "This month",
    range: () => {
      const now = new Date();
      return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now };
    },
  },
];

export function DateRangePicker({ value, onChange, placeholder = "Date range", className }: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const from = parseDay(value.from);
  const to = parseDay(value.to);
  const selected: DateRange | undefined = from ? { from, to } : undefined;

  const apply = (range: DateRange | undefined) =>
    onChange({
      from: range?.from ? toDay(range.from) : undefined,
      to: range?.to ? toDay(range.to) : undefined,
    });

  const label = from
    ? to && toDay(to) !== toDay(from)
      ? `${formatDate(from)} – ${formatDate(to)}`
      : formatDate(from)
    : placeholder;

  return (
    <div className={cn("relative", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          className={cn(
            "flex h-10 w-full items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-input px-3 text-left text-[15px] outline-none transition-colors duration-150",
            "focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20",
            from ? "pr-9 text-ink" : "text-ink-faint"
          )}
        >
          <CalendarIcon className="size-4 shrink-0 text-ink-faint" aria-hidden />
          <span className="truncate">{label}</span>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-auto flex-row gap-0 p-0">
          <div className="flex w-36 flex-col gap-0.5 border-r border-border p-2">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[13px] text-ink hover:bg-surface-100"
                onClick={() => {
                  apply(preset.range());
                  setOpen(false);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <Calendar
            mode="range"
            numberOfMonths={2}
            selected={selected}
            defaultMonth={from}
            disabled={{ after: new Date() }}
            onSelect={(range) => {
              apply(range);
              if (range?.from && range.to && toDay(range.from) !== toDay(range.to)) setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {from && (
        <button
          type="button"
          aria-label="Clear date range"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-faint hover:text-ink"
          onClick={() => apply(undefined)}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
