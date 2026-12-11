import { z } from 'zod';

import { addCoded, DetailCode } from '../common/validation';

import {
  BUSINESS_TYPE_PATTERN,
  CURRENCY_PATTERN,
  MAX_BUSINESS_TYPE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_TIMEZONE_LENGTH,
  MIN_NAME_LENGTH,
} from './constants';

/** ISO 4217 codes known to the runtime's ICU data (no hard-coded list to go stale). */
export const isSupportedCurrency = (code: string): boolean => {
  if (!CURRENCY_PATTERN.test(code)) {
    return false;
  }
  return Intl.supportedValuesOf('currency').includes(code);
};

const AREA_CITY_PATTERN = /^[A-Z][A-Za-z]+(\/[A-Za-z0-9_+-]+)+$/;

/**
 * A valid IANA zone name, e.g. Asia/Kolkata, Europe/Berlin, UTC. Intl accepts any casing and
 * legacy abbreviations ("asia/kolkata", "EST"); the canonical Area/City spelling is the contract.
 */
export const isValidTimeZone = (zone: string): boolean => {
  if (zone !== 'UTC' && !AREA_CITY_PATTERN.test(zone)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

const nameField = z.string().trim().min(MIN_NAME_LENGTH).max(MAX_NAME_LENGTH);
const businessTypeField = z
  .string()
  .trim()
  .min(2)
  .max(MAX_BUSINESS_TYPE_LENGTH)
  .regex(BUSINESS_TYPE_PATTERN, 'Use a lowercase identifier such as "printing".');
const currencyField = z
  .string()
  .regex(CURRENCY_PATTERN, 'Use a three-letter uppercase ISO 4217 code.')
  .superRefine((value, ctx) => {
    if (!isSupportedCurrency(value)) {
      addCoded(ctx, DetailCode.InvalidFormat, 'This is not a supported ISO 4217 currency.');
    }
  });
const timezoneField = z
  .string()
  .trim()
  .min(1)
  .max(MAX_TIMEZONE_LENGTH)
  .superRefine((value, ctx) => {
    if (!isValidTimeZone(value)) {
      addCoded(ctx, DetailCode.InvalidFormat, 'This is not a valid IANA timezone.');
    }
  });

/** Unknown keys (id, setupCompleted, logoUrl, businessId, ...) are rejected, never ignored. */
export const businessUpdateSchema = z
  .strictObject({
    name: nameField.optional(),
    businessType: businessTypeField.optional(),
    currency: currencyField.optional(),
    timezone: timezoneField.optional(),
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

/** One-time setup states the whole profile. */
export const businessSetupSchema = z.strictObject({
  name: nameField,
  businessType: businessTypeField,
  currency: currencyField,
  timezone: timezoneField,
});

export type TBusinessUpdate = z.output<typeof businessUpdateSchema>;
export type TBusinessSetup = z.output<typeof businessSetupSchema>;
