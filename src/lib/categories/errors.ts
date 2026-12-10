import { ApiError } from '../common/errors';

import { CategoryErrorCode, UniqueIndex } from './constants';

const conflict = (code: string, message: string): ApiError => new ApiError(409, code, message);

export const categoryNotFound = (): ApiError =>
  new ApiError(404, CategoryErrorCode.CategoryNotFound, 'Category not found.');

export const subcategoryNotFound = (): ApiError =>
  new ApiError(404, CategoryErrorCode.SubcategoryNotFound, 'Subcategory not found.');

export const categoryNameTaken = (): ApiError =>
  conflict(
    CategoryErrorCode.CategoryNameTaken,
    'A category with this name already exists for this kind.',
  );

export const subcategoryNameTaken = (): ApiError =>
  conflict(
    CategoryErrorCode.SubcategoryNameTaken,
    'A subcategory with this name already exists in this category.',
  );

export const categoryInactive = (): ApiError =>
  conflict(CategoryErrorCode.CategoryInactive, 'The parent category is inactive.');

export const categoryKindLocked = (): ApiError =>
  conflict(
    CategoryErrorCode.CategoryKindLocked,
    'The kind of a category that transactions or items reference cannot be changed.',
  );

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

/**
 * A request that lost a race past the pre-check hits the unique index. Maps that Postgres
 * error to the same 409 the pre-check returns; any other error is returned unchanged.
 */
export function mapUniqueViolation(error: unknown): unknown {
  const text = collectText(error);
  if (!/23505|duplicate key|unique/i.test(text)) {
    return error;
  }
  if (text.includes(UniqueIndex.CategoryName)) {
    return categoryNameTaken();
  }
  if (text.includes(UniqueIndex.SubcategoryName)) {
    return subcategoryNameTaken();
  }
  return error;
}
