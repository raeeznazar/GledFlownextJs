import { z } from 'zod';

import { EntityStatus, StatusFilter } from '../common/constants';
import { SortOrder, paginationFields, searchField, sortOrderField } from '../common/pagination';
import { parseQuery } from '../common/validation';
import { isValidMoneyString } from '../transactions/money';

import { ItemSortField, ItemType, MAX_ITEM_NAME_LENGTH, MIN_ITEM_NAME_LENGTH } from './constants';

const nameField = z.string().trim().min(MIN_ITEM_NAME_LENGTH).max(MAX_ITEM_NAME_LENGTH);
const itemTypeField = z.enum([ItemType.Product, ItemType.Service]);

/** NUMERIC(14,2): decimal string, >= 0 (no sign), at most 12 integer digits, 2 decimals. */
const priceField = z.string().refine(isValidMoneyString, {
  message: 'Enter a non-negative amount with up to 2 decimals.',
});

/**
 * Strict: id, status, createdBy, businessId, standardCost (decision D-15 is unconfirmed) and
 * every other unknown key are rejected rather than ignored.
 */
export const itemCreateSchema = z.strictObject({
  name: nameField,
  itemType: itemTypeField,
  categoryId: z.uuid(),
  subcategoryId: z.uuid().nullish(),
  defaultPrice: priceField,
});

export const itemUpdateSchema = z
  .strictObject({
    name: nameField.optional(),
    itemType: itemTypeField.optional(),
    categoryId: z.uuid().optional(),
    subcategoryId: z.uuid().nullable().optional(),
    defaultPrice: priceField.optional(),
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const itemListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  itemType: itemTypeField.optional(),
  categoryId: z.uuid().optional(),
  subcategoryId: z.uuid().optional(),
  status: z
    .enum([EntityStatus.Active, EntityStatus.Inactive, StatusFilter.All])
    .default(EntityStatus.Active),
  sortBy: z
    .enum([ItemSortField.Name, ItemSortField.DefaultPrice, ItemSortField.CreatedAt])
    .default(ItemSortField.Name),
  sortOrder: sortOrderField.default(SortOrder.Asc),
});

export type TItemCreate = z.output<typeof itemCreateSchema>;
export type TItemUpdate = z.output<typeof itemUpdateSchema>;
export type TItemListQuery = z.output<typeof itemListQuerySchema>;

/** Spec 15: invalid values of known query params are 400 with details; unknown ones are ignored. */
export function parseItemListQuery(params: URLSearchParams): TItemListQuery {
  return parseQuery(itemListQuerySchema, params);
}
