"use client";

import { ClockIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TimePickerProps {
  id?: string;
  /** Local time as `HH:mm:ss` (empty string when unset). */
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** Local clock time of `date` as `HH:mm:ss` (never UTC, so it matches the user's clock). */
export function toTimeString(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Time field styled like `DatePicker`. It wraps the native time input (step=1 shows seconds),
 * so the browser supplies the keyboard entry and the AM/PM segment for the user's locale.
 */
export function TimePicker({ id, value, onChange, className }: TimePickerProps) {
  return (
    <div className="relative flex items-center">
      <input
        id={id}
        type="time"
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "h-10 w-full appearance-none rounded-[var(--radius-sm)] border border-border bg-input px-3 pr-10 text-left text-[15px] text-ink outline-none transition-colors duration-150",
          "focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20",
          "[&::-webkit-calendar-picker-indicator]:hidden",
          className
        )}
      />
      <ClockIcon className="pointer-events-none absolute right-3 size-4 text-ink-faint" aria-hidden />
    </div>
  );
}
