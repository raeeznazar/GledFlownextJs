import { z } from 'zod';

import { EntityStatus, StatusFilter } from '../common/constants';
import { validationFailed } from '../common/errors';
import {
  paginationFields,
  searchField,
  sortByField,
  sortOrderField,
  SortOrder,
} from '../common/pagination';

import {
  CODE_PATTERN,
  MAX_CODE_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  MAX_SORT_ORDER,
  MIN_CODE_LENGTH,
  MIN_NAME_LENGTH,
  PaymentMethodSortField,
} from './constants';

const nameField = z.string().trim().min(MIN_NAME_LENGTH).max(MAX_NAME_LENGTH);
const codeField = z
  .string()
  .min(MIN_CODE_LENGTH)
  .max(MAX_CODE_LENGTH)
  .regex(CODE_PATTERN, 'Use lowercase letters, digits and underscores only.');
const descriptionField = z.string().trim().max(MAX_DESCRIPTION_LENGTH);
const sortOrderField_ = z.number().int().min(0).max(MAX_SORT_ORDER);

/** Unknown keys (id, isActive, status, businessId, ...) are rejected, never ignored. */
export const paymentMethodCreateSchema = z.strictObject({
  name: nameField,
  code: codeField,
  description: descriptionField.transform(value => (value === '' ? null : value)).optional(),
  sortOrder: sortOrderField_.optional(),
});

/** `code` is immutable (a stable identifier); status changes use deactivate/reactivate. */
export const paymentMethodUpdateSchema = z
  .strictObject({
    name: nameField.optional(),
    description: descriptionField
      .transform(value => (value === '' ? null : value))
      .nullable()
      .optional(),
    sortOrder: sortOrderField_.optional(),
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const paymentMethodListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  status: z
    .enum([EntityStatus.Active, EntityStatus.Inactive, StatusFilter.All])
    .default(StatusFilter.All),
  sortBy: sortByField(
    [
      PaymentMethodSortField.SortOrder,
      PaymentMethodSortField.Name,
      PaymentMethodSortField.CreatedAt,
    ],
    PaymentMethodSortField.SortOrder,
  ),
  sortOrder: sortOrderField.default(SortOrder.Asc),
});

export type TPaymentMethodCreate = z.output<typeof paymentMethodCreateSchema>;
export type TPaymentMethodUpdate = z.output<typeof paymentMethodUpdateSchema>;
export type TPaymentMethodListQuery = z.output<typeof paymentMethodListQuerySchema>;

const idSchema = z.uuid();

/** A malformed UUID path parameter is a 422 VALIDATION_FAILED. */
export function parseId(value: string, field: string): string {
  const result = idSchema.safeParse(value);
  if (!result.success) {
    throw validationFailed([{ field, code: 'INVALID_FORMAT', message: 'Must be a valid UUID.' }]);
  }
  return result.data.toLowerCase();
}
