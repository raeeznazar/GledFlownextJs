import { ApiError } from "../common/errors";

import { CategoryErrorCode, UniqueIndex } from "./constants";
import type { IReferenceCounts } from "./repository";

const conflict = (code: string, message: string): ApiError =>
  new ApiError(409, code, message);

export const categoryNotFound = (): ApiError =>
  new ApiError(404, CategoryErrorCode.CategoryNotFound, "Category not found.");

export const subcategoryNotFound = (): ApiError =>
  new ApiError(
    404,
    CategoryErrorCode.SubcategoryNotFound,
    "Subcategory not found.",
  );

export const categoryNameTaken = (): ApiError =>
  conflict(
    CategoryErrorCode.CategoryNameTaken,
    "A category with this name already exists.",
  );

export const subcategoryNameTaken = (): ApiError =>
  conflict(
    CategoryErrorCode.SubcategoryNameTaken,
    "A subcategory with this name already exists in this category.",
  );

export const categoryInactive = (): ApiError =>
  conflict(
    CategoryErrorCode.CategoryInactive,
    "The parent category is inactive.",
  );

export const categoryInUse = (counts?: IReferenceCounts): ApiError =>
  conflict(
    CategoryErrorCode.CategoryInUse,
    `The category is used by ${describeUsage(counts)} and cannot be deleted. Deactivate it instead.`,
  );

export const subcategoryInUse = (counts?: IReferenceCounts): ApiError =>
  conflict(
    CategoryErrorCode.SubcategoryInUse,
    `The subcategory is used by ${describeUsage(counts)} and cannot be deleted. ` +
      "Deactivate it instead.",
  );

/** `counts` is absent when the database refused the delete after our check (a lost race). */
function describeUsage(counts?: IReferenceCounts): string {
  if (!counts) {
    return "other records";
  }
  return `${counts.transactionCount} transaction(s) and ${counts.itemCount} item(s)`;
}

/** True when Postgres refused a DELETE because a row still references the target (SQLSTATE 23503). */
export function isForeignKeyViolation(error: unknown): boolean {
  return /23503|foreign key/i.test(collectText(error));
}

function collectText(error: unknown, depth = 0): string {
  if (!error || typeof error !== "object" || depth > 4) {
    return "";
  }
  const { message, cause, code, constraint } = error as Record<string, unknown>;
  return (
    [message, code, constraint]
      .filter((part) => typeof part === "string")
      .join(" ") +
    " " +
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
