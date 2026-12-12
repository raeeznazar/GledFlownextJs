/** Shared constants for the Products & Services (Items) module (spec section 8A). */

export const ItemPermission = {
  View: 'item:view',
  Create: 'item:create',
  Edit: 'item:edit',
  Deactivate: 'item:deactivate',
  Delete: 'item:delete',
} as const;

/** What the caller may do with one item; the UI shows or hides its buttons from this. */
export const ItemAction = {
  Edit: 'edit',
  Deactivate: 'deactivate',
  Reactivate: 'reactivate',
  Delete: 'delete',
} as const;
export type TItemAction = (typeof ItemAction)[keyof typeof ItemAction];

export const ItemType = { Product: 'product', Service: 'service' } as const;
export type TItemType = (typeof ItemType)[keyof typeof ItemType];

export const MIN_ITEM_NAME_LENGTH = 2;
export const MAX_ITEM_NAME_LENGTH = 100;

export const ItemSortField = {
  Name: 'name',
  DefaultPrice: 'defaultPrice',
  CreatedAt: 'createdAt',
} as const;
export type TItemSortField = (typeof ItemSortField)[keyof typeof ItemSortField];

export const ItemErrorCode = {
  ItemNotFound: 'ITEM_NOT_FOUND',
  ItemNameTaken: 'ITEM_NAME_TAKEN',
  ItemAlreadyInactive: 'ITEM_ALREADY_INACTIVE',
  ItemAlreadyActive: 'ITEM_ALREADY_ACTIVE',
  /** Implementation choice: the spec is silent on editing an inactive item. */
  ItemInactive: 'ITEM_INACTIVE',
  ItemInUse: 'ITEM_IN_USE',
  SubcategoryCategoryMismatch: 'SUBCATEGORY_CATEGORY_MISMATCH',
  SubcategoryInactive: 'SUBCATEGORY_INACTIVE',
} as const;

// Dotted lowercase, matching the existing category/transaction audit convention.
export const ItemAuditAction = {
  Created: 'item.created',
  Updated: 'item.updated',
  Deactivated: 'item.deactivated',
  Reactivated: 'item.reactivated',
  Deleted: 'item.deleted',
} as const;

export const ITEM_AUDIT_ENTITY = 'item';

/** Name of the unique index (lower(name)); a prefix because the migration appends a hash. */
export const ITEM_NAME_UNIQUE_INDEX = 'items_name_lower_unique';

/** Name-conflict probes fetch at most this many rows (the excluded row plus one other). */
export const NAME_CONFLICT_PROBE_LIMIT = 2;
