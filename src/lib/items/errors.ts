import { ApiError } from '../common/errors';

import { ITEM_NAME_UNIQUE_INDEX, ItemErrorCode } from './constants';

const conflict = (code: string, message: string): ApiError => new ApiError(409, code, message);

export const itemNotFound = (): ApiError =>
  new ApiError(404, ItemErrorCode.ItemNotFound, 'Item not found.');

export const itemNameTaken = (): ApiError =>
  conflict(ItemErrorCode.ItemNameTaken, 'An item with this name already exists.');

export const itemInactive = (): ApiError =>
  conflict(ItemErrorCode.ItemInactive, 'An inactive item cannot be edited. Reactivate it first.');

export const itemInUse = (): ApiError =>
  conflict(
    ItemErrorCode.ItemInUse,
    'This item is used by transactions and cannot be deleted. Deactivate it instead.',
  );

export const subcategoryCategoryMismatch = (): ApiError =>
  new ApiError(
    422,
    ItemErrorCode.SubcategoryCategoryMismatch,
    'The subcategory does not belong to the selected category.',
  );

export const subcategoryInactive = (): ApiError =>
  conflict(ItemErrorCode.SubcategoryInactive, 'The subcategory is inactive.');

function collectText(error: unknown, depth = 0): string {
  if (!error || typeof error !== 'object' || depth > 4) {
    return '';
  }
  const { message, cause, code, constraint } = error as Record<string, unknown>;
  return (
    [message, code, constraint].filter(part => typeof part === 'string').join(' ') +
    ' ' +
    collectText(cause, depth + 1)
  );
}

/** A request that lost a race hits the unique index: same 409 as the pre-check. */
export function mapItemUniqueViolation(error: unknown): unknown {
  const text = collectText(error);
  return /23505|duplicate key|unique/i.test(text) && text.includes(ITEM_NAME_UNIQUE_INDEX)
    ? itemNameTaken()
    : error;
}
