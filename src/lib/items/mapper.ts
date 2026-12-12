import { formatMoney } from '../transactions/money';

import { EntityStatus, type TEntityStatus } from '../common/constants';

import { ItemAction, ItemPermission, type TItemAction, type TItemType } from './constants';

export interface IItemRow {
  readonly id: string;
  readonly name: string;
  readonly itemType: string;
  readonly defaultPrice: string;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly category: { readonly id: string; readonly name: string } | null;
  readonly subcategory: { readonly id: string; readonly name: string } | null;
}

export interface IItemDto {
  readonly id: string;
  readonly name: string;
  readonly itemType: TItemType;
  readonly category: { readonly id: string; readonly name: string } | null;
  readonly subcategory: { readonly id: string; readonly name: string } | null;
  readonly defaultPrice: string;
  readonly status: TEntityStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** standardCost is intentionally absent until decision D-15 is confirmed. */
export const toItemDto = (row: IItemRow): IItemDto => ({
  id: row.id,
  name: row.name,
  itemType: row.itemType as TItemType,
  category: row.category ? { id: row.category.id, name: row.category.name } : null,
  subcategory: row.subcategory ? { id: row.subcategory.id, name: row.subcategory.name } : null,
  defaultPrice: formatMoney(row.defaultPrice),
  status: row.status as TEntityStatus,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** Actions the caller's permissions allow for an item in its current status. */
export const computeItemActions = (
  status: TEntityStatus,
  permissions: readonly string[],
): TItemAction[] => {
  const actions: TItemAction[] = [];
  if (permissions.includes(ItemPermission.Edit) && status === EntityStatus.Active) {
    actions.push(ItemAction.Edit);
  }
  if (permissions.includes(ItemPermission.Deactivate)) {
    actions.push(status === EntityStatus.Active ? ItemAction.Deactivate : ItemAction.Reactivate);
  }
  if (permissions.includes(ItemPermission.Delete)) {
    actions.push(ItemAction.Delete);
  }
  return actions;
};

/** Adds the caller's `allowedActions` to an item response. */
export const withItemActions = (
  item: IItemDto,
  permissions: readonly string[],
): IItemDto & { readonly allowedActions: TItemAction[] } => ({
  ...item,
  allowedActions: computeItemActions(item.status, permissions),
});
