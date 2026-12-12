"use client";

import { Badge } from "@/components/ui/Badge";

export type CustomerMode = "existing" | "new";

const MODES: { value: CustomerMode; label: string }[] = [
  { value: "existing", label: "Existing" },
  { value: "new", label: "New" },
];

/** Two clickable badges that switch the customer field between picking and creating. */
export function CustomerModeToggle({
  value,
  onChange,
}: {
  value: CustomerMode;
  onChange: (mode: CustomerMode) => void;
}) {
  return (
    <div
      className="flex items-center gap-1.5"
      role="group"
      aria-label="Customer type"
    >
      {MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          aria-pressed={value === mode.value}
          onClick={() => onChange(mode.value)}
          className="rounded-[var(--radius-full)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        >
          <Badge
            tone={value === mode.value ? "brand" : "neutral"}
            className="cursor-pointer"
          >
            {mode.label}
          </Badge>
        </button>
      ))}
    </div>
  );
}
