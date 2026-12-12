import { z } from 'zod';

import { EntityStatus, StatusFilter } from '../common/constants';
import { validationFailed } from '../common/errors';

import {
  MAX_INITIAL_SUBCATEGORIES,
  MAX_NAME_LENGTH,
  MAX_SORT_ORDER,
  MIN_NAME_LENGTH,
} from './constants';

const nameField = z.string().trim().min(MIN_NAME_LENGTH).max(MAX_NAME_LENGTH);
const sortOrderField = z.number().int().min(0).max(MAX_SORT_ORDER);
const initialSubcategoriesField = z
  .array(nameField)
  .max(MAX_INITIAL_SUBCATEGORIES)
  .refine(names => new Set(names.map(name => name.toLowerCase())).size === names.length, {
    message: 'Subcategory names must be unique.',
  });

/** Unknown keys (id, status, businessId, categoryId, ...) are rejected, never ignored. */
export const categoryCreateSchema = z.strictObject({
  name: nameField,
  subcategories: initialSubcategoriesField.default([]),
  sortOrder: sortOrderField.optional(),
});

export const categoryUpdateSchema = z
  .strictObject({
    name: nameField.optional(),
    sortOrder: sortOrderField.optional(),
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const subcategoryCreateSchema = z.strictObject({
  name: nameField,
  sortOrder: sortOrderField.optional(),
});

export const subcategoryUpdateSchema = z
  .strictObject({
    name: nameField.optional(),
    sortOrder: sortOrderField.optional(),
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const categoryListQuerySchema = z.object({
  status: z
    .enum([EntityStatus.Active, EntityStatus.Inactive, StatusFilter.All])
    // Inactive categories and subcategories are hidden unless asked for (status=all|inactive).
    .default(EntityStatus.Active),
  search: z.string().trim().max(MAX_NAME_LENGTH).optional(),
  // Only "subcategories" is defined; an empty value turns nesting off.
  include: z
    .string()
    .refine(
      value => value.split(',').every(part => part === '' || part.trim() === 'subcategories'),
      {
        message: 'Only "subcategories" can be included.',
      },
    )
    .default('subcategories'),
});

export type TCategoryCreate = z.output<typeof categoryCreateSchema>;
export type TCategoryUpdate = z.output<typeof categoryUpdateSchema>;
export type TSubcategoryCreate = z.output<typeof subcategoryCreateSchema>;
export type TSubcategoryUpdate = z.output<typeof subcategoryUpdateSchema>;
export type TCategoryListQuery = z.output<typeof categoryListQuerySchema>;

const idSchema = z.uuid();

/** Spec test plan: a malformed UUID path parameter is a 422 VALIDATION_FAILED. */
export function parseId(value: string, field: string): string {
  const result = idSchema.safeParse(value);
  if (!result.success) {
    throw validationFailed([{ field, code: 'INVALID_FORMAT', message: 'Must be a valid UUID.' }]);
  }
  return result.data.toLowerCase();
}
