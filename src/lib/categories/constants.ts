/** Shared constants for the Category and Subcategory module (spec sections 7, 8, 12). */

export const CategoryPermission = {
  View: 'category:view',
  Create: 'category:create',
  Edit: 'category:edit',
  Deactivate: 'category:deactivate',
  Delete: 'category:delete',
} as const;

/** What the caller may do with one category; the UI shows or hides its buttons from this. */
export const CategoryAction = {
  Edit: 'edit',
  Deactivate: 'deactivate',
  Reactivate: 'reactivate',
  Delete: 'delete',
} as const;
export type TCategoryAction = (typeof CategoryAction)[keyof typeof CategoryAction];

export const MIN_NAME_LENGTH = 2;
export const MAX_NAME_LENGTH = 60;
/** Most subcategories that can be supplied when a category is created. */
export const MAX_INITIAL_SUBCATEGORIES = 50;
/** Spec 7.2 CAT-01: bounded set, returned whole, hard cap 500. */
export const MAX_CATEGORIES_LISTED = 500;
/** Largest value of the INT4 sort_order column. */
export const MAX_SORT_ORDER = 2_147_483_647;
/** Hex characters of the content hash kept in the lookups version / ETag. */
export const LOOKUP_VERSION_HASH_LENGTH = 16;
/** Spacing between auto-assigned sort orders (next = max + 1). */
export const SORT_ORDER_STEP = 1;
/** Safety TTL for the lookup cache (multi-instance deployments rely on it, see lookup-cache). */
export const LOOKUP_CACHE_TTL_MS = 60 * 1000;

export const CategoryErrorCode = {
  CategoryNotFound: 'CATEGORY_NOT_FOUND',
  CategoryNameTaken: 'CATEGORY_NAME_TAKEN',
  CategoryAlreadyInactive: 'CATEGORY_ALREADY_INACTIVE',
  CategoryAlreadyActive: 'CATEGORY_ALREADY_ACTIVE',
  CategoryInactive: 'CATEGORY_INACTIVE',
  CategoryLimitExceeded: 'CATEGORY_LIMIT_EXCEEDED',
  CategoryInUse: 'CATEGORY_IN_USE',
  SubcategoryInUse: 'SUBCATEGORY_IN_USE',
  SubcategoryNotFound: 'SUBCATEGORY_NOT_FOUND',
  SubcategoryNameTaken: 'SUBCATEGORY_NAME_TAKEN',
  SubcategoryAlreadyInactive: 'SUBCATEGORY_ALREADY_INACTIVE',
  SubcategoryAlreadyActive: 'SUBCATEGORY_ALREADY_ACTIVE',
} as const;

export const CategoryAuditAction = {
  CategoryCreated: 'category.created',
  CategoryRenamed: 'category.renamed',
  CategoryReordered: 'category.reordered',
  CategoryDeactivated: 'category.deactivated',
  CategoryReactivated: 'category.reactivated',
  CategoryDeleted: 'category.deleted',
  SubcategoryCreated: 'subcategory.created',
  SubcategoryRenamed: 'subcategory.renamed',
  SubcategoryReordered: 'subcategory.reordered',
  SubcategoryDeactivated: 'subcategory.deactivated',
  SubcategoryReactivated: 'subcategory.reactivated',
  SubcategoryDeleted: 'subcategory.deleted',
} as const;

export const AuditEntityType = {
  Category: 'category',
  Subcategory: 'subcategory',
} as const;

/** Postgres unique-index names (migrations) used to map a lost race to the right 409. */
export const UniqueIndex = {
  CategoryName: 'categories_name_lower_unique',
  SubcategoryName: 'subcategories_category_name_lower_unique',
} as const;
/** Name-conflict probes fetch at most this many rows (the excluded row plus one other). */
export const NAME_CONFLICT_PROBE_LIMIT = 2;
