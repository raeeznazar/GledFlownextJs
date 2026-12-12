import { clsx, type ClassValue } from "clsx";
import Decimal from "decimal.js";
import { extendTailwindMerge } from "tailwind-merge";

// `text-button` is a custom font-size token (globals.css). Without registering it,
// twMerge reads it as a text colour and drops colour classes such as `text-white`.
const twMerge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: ["button"] }] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** A money value: a decimal string from the API, a `Decimal`, or (legacy) a number. */
export type MoneyValue = string | Decimal | number;

function formatMoneyValue(value: MoneyValue, currency: string, fractionDigits: number): string {
  let amount: Decimal;
  try {
    amount = new Decimal(value);
  } catch {
    amount = new Decimal(0);
  }
  if (!amount.isFinite()) {
    amount = new Decimal(0);
  }
  const fixed = amount
    .toDecimalPlaces(fractionDigits, Decimal.ROUND_HALF_UP)
    .toFixed(fractionDigits) as `${number}`;
  // Intl formats the exact decimal string (no float round trip) when given a string.
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(fixed);
}

export function formatCurrency(value: MoneyValue, currency = "INR"): string {
  return formatMoneyValue(value, currency, 0);
}

/** Like `formatCurrency` but keeps paise, for amounts that can carry them (discounts). */
export function formatCurrencyExact(value: MoneyValue, currency = "INR"): string {
  return formatMoneyValue(value, currency, 2);
}

export function formatDate(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/** `HH:mm` (24-hour, already in the business time zone) as `10:30 AM`; empty when malformed. */
export function formatTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return "";
  const period = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function formatDateTime(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomLatency(min = 300, max = 1000) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
