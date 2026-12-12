"use client";

import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import * as RPNInput from "react-phone-number-input";
import flags from "react-phone-number-input/flags";
import en from "react-phone-number-input/locale/en.json";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { isValidPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

type CountryOption = { value: RPNInput.Country; label: string };

const COUNTRY_OPTIONS: CountryOption[] = RPNInput.getCountries().map(
  (country) => ({
    value: country,
    label: (en as Record<string, string>)[country] ?? country,
  }),
);

const FIELD_CLASS =
  "h-10 border border-border bg-input text-[15px] text-ink outline-none transition-colors placeholder:text-ink-faint focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-[var(--opacity-disabled)]";

export type PhoneInputProps = Omit<
  React.ComponentProps<"input">,
  "onChange" | "value" | "ref"
> &
  Omit<RPNInput.Props<typeof RPNInput.default>, "onChange"> & {
    /** Receives the number in E.164 (`+918086666448`), or `""` while empty. */
    onChange?: (value: RPNInput.Value | "") => void;
    error?: string;
  };

function FlagIcon({ country, countryName }: RPNInput.FlagProps) {
  const Flag = flags[country];
  return (
    <span className="flex h-4 w-6 overflow-hidden rounded-[2px] bg-surface-100 [&_svg]:size-full">
      {Flag ? <Flag title={countryName} /> : null}
    </span>
  );
}

interface CountrySelectProps {
  disabled?: boolean;
  value: RPNInput.Country;
  options: CountryOption[];
  onChange: (country: RPNInput.Country) => void;
}

function CountrySelect({
  disabled,
  value,
  options,
  onChange,
}: CountrySelectProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  const visible = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) ||
        `+${RPNInput.getCountryCallingCode(option.value)}`.includes(needle),
    );
  }, [options, query]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        aria-label="Select country"
        className={cn(
          FIELD_CLASS,
          "flex shrink-0 items-center gap-1.5 rounded-s-[var(--radius-sm)] rounded-e-none border-e-0 px-3",
        )}
      >
        <FlagIcon country={value} countryName={value} />
        <ChevronsUpDown className="size-3.5 text-ink-faint" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] p-0">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search country..."
          aria-label="Search country"
          className="h-10 w-full border-b border-border bg-transparent px-3 text-[15px] text-ink outline-none placeholder:text-ink-faint"
        />
        <ul role="listbox" className="max-h-64 overflow-y-auto p-1">
          {visible.length === 0 ? (
            <li className="px-3 py-6 text-center text-body-sm text-ink-muted">
              No country found.
            </li>
          ) : (
            visible.map((option) => (
              <li
                key={option.value}
                role="option"
                aria-selected={option.value === value}
              >
                <button
                  type="button"
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-body-sm text-ink hover:bg-surface-100"
                >
                  <FlagIcon country={option.value} countryName={option.label} />
                  <span className="flex-1 truncate">{option.label}</span>
                  <span className="text-ink-muted">
                    +{RPNInput.getCountryCallingCode(option.value)}
                  </span>
                  {option.value === value ? (
                    <Check className="size-4 text-brand" />
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** Module-level so its identity is stable and the open popover survives re-renders. */
function PhoneCountrySelect(props: Omit<CountrySelectProps, "options">) {
  return <CountrySelect {...props} options={COUNTRY_OPTIONS} />;
}

const PhoneTextInput = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<"input">
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      FIELD_CLASS,
      "w-full min-w-0 rounded-e-[var(--radius-sm)] rounded-s-none px-3",
      className,
    )}
    {...props}
  />
));
PhoneTextInput.displayName = "PhoneTextInput";

/** Phone field with a searchable country picker (India by default); the value is E.164. */
export const PhoneInput = React.forwardRef<
  React.ComponentRef<typeof RPNInput.default>,
  PhoneInputProps
>(({ className, onChange, onBlur, error, ...props }, ref) => {
  const [hasLeftField, setHasLeftField] = React.useState(false);
  const text = typeof props.value === "string" ? props.value : "";
  // A filled number is checked as soon as the user leaves the field, not only on Save.
  const message =
    error ??
    (hasLeftField && text && !isValidPhone(text)
      ? "Enter a valid phone number"
      : undefined);

  return (
    <div className="flex w-full flex-col gap-1.5">
      <RPNInput.default
        ref={ref}
        className={cn("flex", className)}
        flagComponent={FlagIcon}
        countrySelectComponent={PhoneCountrySelect}
        inputComponent={PhoneTextInput}
        smartCaret={false}
        limitMaxLength
        defaultCountry="IN"
        international
        countryCallingCodeEditable={false}
        onChange={(value) => onChange?.(value ?? "")}
        onBlur={(event) => {
          setHasLeftField(true);
          onBlur?.(event);
        }}
        {...props}
      />
      {message ? <p className="text-caption text-danger">{message}</p> : null}
    </div>
  );
});
PhoneInput.displayName = "PhoneInput";
