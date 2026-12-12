import { z } from 'zod';

import { readTransactionConfig } from '../common/config';
import { isRealCalendarDate } from '../common/dates';
import { paginationFields, searchField, sortOrderField } from '../common/pagination';
import { DetailCode, addCoded } from '../common/validation';

import {
  DatePreset,
  MAX_PAYEE_LENGTH,
  MAX_REASON_LENGTH,
  MAX_REMARKS_LENGTH,
  MIN_REASON_LENGTH,
  SortField,
  TransactionStatus,
  TransactionType,
} from './constants';
import { isInFuture } from './occurred-at';
import { isValidMoneyString, isValidQuantityString, toDecimal } from './money';

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * An offset date-time that is also a real instant: the pattern alone admits 25:61 and, because
 * `Date.parse` rolls 2026-02-30 over to March, the calendar date is checked on its own.
 */
export const isValidIsoDateTime = (value: string): boolean =>
  ISO_WITH_OFFSET.test(value) &&
  isRealCalendarDate(value.slice(0, 10)) &&
  !Number.isNaN(Date.parse(value));

interface IDecimalOptions {
  readonly kind: 'money' | 'quantity';
  readonly positive: boolean;
  readonly label: string;
}

const decimalString = ({ kind, positive, label }: IDecimalOptions): z.ZodType<string> =>
  z.string().superRefine((value, ctx) => {
    const valid = kind === 'money' ? isValidMoneyString(value) : isValidQuantityString(value);
    if (!valid) {
      const places = kind === 'money' ? '2' : '3';
      addCoded(
        ctx,
        DetailCode.InvalidFormat,
        `Enter ${label} as a number with up to ${places} decimals.`,
      );
      return;
    }
    const amount = toDecimal(value);
    if (positive && !amount.gt(0)) {
      addCoded(ctx, DetailCode.MustBePositive, `Enter ${label} greater than 0.`);
    }
  });

const occurredAtField: z.ZodType<Date> = z
  .string()
  .superRefine((value, ctx) => {
    if (!isValidIsoDateTime(value)) {
      addCoded(ctx, DetailCode.InvalidFormat, 'Use an ISO-8601 date-time with an offset.');
      return;
    }
    if (isInFuture(new Date(value))) {
      addCoded(ctx, DetailCode.InFuture, 'The date cannot be in the future.');
    }
  })
  .transform(value => new Date(value));

const uuidField = z.uuid();
const remarksField = z.string().max(MAX_REMARKS_LENGTH);
const reasonField = z.string().trim().min(MIN_REASON_LENGTH).max(MAX_REASON_LENGTH);
const versionField = z.number().int().min(1);

export const incomeCreateSchema = z.strictObject({
  type: z.literal(TransactionType.Income),
  occurredAt: occurredAtField.optional(),
  categoryId: uuidField,
  subcategoryId: uuidField.nullish(),
  itemId: uuidField.nullish(),
  customerId: uuidField.nullish(),
  quantity: decimalString({ kind: 'quantity', positive: true, label: 'a quantity' }),
  unitPrice: decimalString({ kind: 'money', positive: false, label: 'a unit price' }),
  discountAmount: decimalString({ kind: 'money', positive: false, label: 'a discount' }).optional(),
  paymentMethodId: uuidField,
  remarks: remarksField.nullish(),
  printBill: z.boolean().optional(),
});

export const expenseCreateSchema = z.strictObject({
  type: z.literal(TransactionType.Expense),
  occurredAt: occurredAtField.optional(),
  categoryId: uuidField.nullish(),
  subcategoryId: uuidField.nullish(),
  payeeName: z.string().trim().max(MAX_PAYEE_LENGTH).nullish(),
  amount: decimalString({ kind: 'money', positive: true, label: 'an amount' }),
  paymentMethodId: uuidField,
  remarks: remarksField.nullish(),
});

export const refundCreateSchema = z.strictObject({
  amount: decimalString({ kind: 'money', positive: true, label: 'an amount' }),
  reason: reasonField,
  paymentMethodId: uuidField,
  occurredAt: occurredAtField.optional(),
  remarks: remarksField.nullish(),
});

export const cancelSchema = z.strictObject({
  reason: reasonField,
  version: versionField,
});

export const editSchema = z.strictObject({
  version: versionField,
  editReason: z.string().max(MAX_REASON_LENGTH).nullish(),
  occurredAt: occurredAtField.optional(),
  categoryId: uuidField.nullable().optional(),
  subcategoryId: uuidField.nullable().optional(),
  itemId: uuidField.nullable().optional(),
  customerId: uuidField.nullable().optional(),
  quantity: decimalString({ kind: 'quantity', positive: true, label: 'a quantity' }).optional(),
  unitPrice: decimalString({ kind: 'money', positive: false, label: 'a unit price' }).optional(),
  discountAmount: decimalString({ kind: 'money', positive: false, label: 'a discount' }).optional(),
  amount: decimalString({ kind: 'money', positive: true, label: 'an amount' }).optional(),
  payeeName: z.string().trim().max(MAX_PAYEE_LENGTH).nullable().optional(),
  paymentMethodId: uuidField.optional(),
  remarks: remarksField.nullable().optional(),
  printBill: z.boolean().optional(),
  reason: reasonField.optional(),
});

export type TIncomeCreate = z.infer<typeof incomeCreateSchema>;
export type TExpenseCreate = z.infer<typeof expenseCreateSchema>;
export type TRefundCreate = z.infer<typeof refundCreateSchema>;
export type TCancelInput = z.infer<typeof cancelSchema>;
export type TEditInput = z.infer<typeof editSchema>;

// ---- Query-string schema (TXN-01 / TXN-07) -------------------------------------------------

const enumValues = <TValue extends string>(source: Record<string, TValue>): [TValue, ...TValue[]] =>
  Object.values(source) as [TValue, ...TValue[]];

const csv = (value: string): string[] =>
  value
    .split(',')
    .map(part => part.trim())
    .filter(part => part.length > 0);

const csvOf = <TItem extends z.ZodType>(item: TItem): z.ZodType<Array<z.output<TItem>>> =>
  z.string().transform((value, ctx) => {
    const parts = csv(value);
    const parsed: Array<z.output<TItem>> = [];
    for (const part of parts) {
      const result = item.safeParse(part);
      if (result.success) {
        parsed.push(result.data);
      }
    }
    if (parts.length === 0 || parts.length > readTransactionConfig().maxCsvValues || parsed.length !== parts.length) {
      addCoded(ctx, DetailCode.InvalidFormat, 'Provide a comma-separated list of valid values.');
      return z.NEVER;
    }
    return parsed;
  });

export const isValidDateBoundary = (value: string): boolean =>
  DATE_ONLY.test(value) ? isRealCalendarDate(value) : isValidIsoDateTime(value);

const dateBoundary = z.string().refine(isValidDateBoundary, {
  error: 'Use a real date as YYYY-MM-DD or an ISO-8601 date-time with an offset.',
});

const filterShape = {
  search: searchField,
  type: csvOf(z.enum(enumValues(TransactionType))).optional(),
  status: csvOf(z.enum(enumValues(TransactionStatus))).optional(),
  datePreset: z.enum(enumValues(DatePreset)).optional(),
  dateFrom: dateBoundary.optional(),
  dateTo: dateBoundary.optional(),
  categoryId: csvOf(z.uuid()).optional(),
  subcategoryId: csvOf(z.uuid()).optional(),
  itemId: csvOf(z.uuid()).optional(),
  customerId: csvOf(z.uuid()).optional(),
  paymentMethodId: csvOf(z.uuid()).optional(),
  recordedById: csvOf(z.uuid()).optional(),
  refundable: z
    .enum(['true', 'false'])
    .transform(value => value === 'true')
    .optional(),
  sortBy: z.enum(enumValues(SortField)).optional(),
  sortOrder: sortOrderField.optional(),
};

const rangeRules = (
  value: { datePreset?: string; dateFrom?: string; dateTo?: string },
  ctx: z.RefinementCtx,
): void => {
  if (value.datePreset && (value.dateFrom || value.dateTo)) {
    addCoded(ctx, DetailCode.InvalidFormat, 'datePreset cannot be combined with dateFrom/dateTo.');
  }
  if (value.dateFrom && value.dateTo && Date.parse(value.dateFrom) > Date.parse(value.dateTo)) {
    addCoded(ctx, DetailCode.OutOfRange, 'dateFrom must not be after dateTo.');
  }
};

export const listQuerySchema = z
  .object({
    ...filterShape,
    ...paginationFields,
  })
  .superRefine(rangeRules);

export const exportQuerySchema = z
  .object({
    ...filterShape,
    format: z.enum(['csv', 'xlsx']),
  })
  .superRefine(rangeRules);

export type TListQuery = z.infer<typeof listQuerySchema>;
export type TExportQuery = z.infer<typeof exportQuerySchema>;

export const transactionIdSchema = z.uuid();

export const idempotencyKeySchema = z.uuid({ version: 'v4' });
