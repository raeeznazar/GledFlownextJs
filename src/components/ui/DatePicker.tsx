"use client";

import { useState } from "react";
import { CalendarIcon } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn, formatDate } from "@/lib/utils";

export interface DatePickerProps {
  id?: string;
  /** Calendar day as `YYYY-MM-DD` (empty string when unset). */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

// `YYYY-MM-DD` <-> local Date, avoiding the UTC shift of `new Date("YYYY-MM-DD")`.
function parseDay(value: string): Date | undefined {
  const [y, m, d] = value.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : undefined;
}

export function toDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function DatePicker({ id, value, onChange, placeholder = "Pick a date", className }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = parseDay(value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        className={cn(
          "flex h-10 w-full items-center justify-between rounded-[var(--radius-sm)] border border-border bg-input px-3 text-left text-[15px] outline-none transition-colors duration-150",
          "focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20",
          selected ? "text-ink" : "text-ink-faint",
          className
        )}
      >
        {selected ? formatDate(selected) : placeholder}
        <CalendarIcon className="size-4 text-ink-faint" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          onSelect={(day) => {
            if (!day) return;
            onChange(toDay(day));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
