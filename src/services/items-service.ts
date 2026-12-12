import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type { ApiResponse, Paginated } from "@/types";

export type ItemType = "product" | "service";
export type ItemStatus = "active" | "inactive";
export type ItemStatusFilter = ItemStatus | "all";

/** ITM-01 / ITM-03 item: the price is a decimal string. */
export interface Item {
  id: string;
  name: string;
  itemType: ItemType;
  category: { id: string; name: string } | null;
  subcategory: { id: string; name: string } | null;
  /** Selling price per unit, a decimal string. */
  defaultPrice: string;
  status: ItemStatus;
  createdAt: string;
  updatedAt: string;
  /** What the caller may do with this item (permission and current status). */
  allowedActions?: ItemAction[];
}

export type ItemAction = "edit" | "deactivate" | "reactivate" | "delete";

/** What the Add Transaction picker needs; every list row carries it. */
export type ItemOption = Item;

export interface ItemQuery {
  page?: number;
  limit?: number;
  search?: string;
  itemType?: ItemType;
  status?: ItemStatusFilter;
}

export interface ItemInput {
  name: string;
  itemType: ItemType;
  categoryId: string;
  /** `null` clears the subcategory on edit. */
  subcategoryId: string | null;
  defaultPrice: string;
}

const PICKER_LIMIT = 100;

/** Pages of items (`GET /api/items`, needs the item view permission). */
export async function fetchItems(query: ItemQuery = {}): Promise<Paginated<Item>> {
  const { data } = await api.get<ApiResponse<Item[]>>(endpoints.items, { params: query });
  return {
    items: data.data,
    page: data.meta?.page ?? 1,
    limit: data.meta?.limit ?? data.data.length,
    total: data.meta?.total ?? data.data.length,
    totalPages: data.meta?.totalPages ?? 1,
  };
}

/** Active catalogue items for the Add Transaction picker. */
export async function fetchItemOptions(): Promise<ItemOption[]> {
  const { items } = await fetchItems({ limit: PICKER_LIMIT, status: "active" });
  return items;
}

export async function fetchItem(id: string): Promise<Item> {
  const { data } = await api.get<ApiResponse<Item>>(endpoints.item(id));
  return data.data;
}

export async function createItem(input: ItemInput): Promise<Item> {
  const { data } = await api.post<ApiResponse<Item>>(endpoints.items, input);
  return data.data;
}

export async function updateItem({ id, input }: { id: string; input: ItemInput }): Promise<Item> {
  const { data } = await api.patch<ApiResponse<Item>>(endpoints.item(id), input);
  return data.data;
}

/** Hard delete; the API answers 409 when transactions use the item (disable it instead). */
export async function deleteItem(id: string): Promise<void> {
  await api.delete(endpoints.item(id));
}

export async function deactivateItem(id: string): Promise<Item> {
  const { data } = await api.post<ApiResponse<Item>>(endpoints.itemDeactivate(id));
  return data.data;
}

export async function reactivateItem(id: string): Promise<Item> {
  const { data } = await api.post<ApiResponse<Item>>(endpoints.itemReactivate(id));
  return data.data;
}

const PRICE_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;

/** The API's money rule: non-negative, at most 12 integer digits and 2 decimals. */
export const isValidPrice = (value: string): boolean => PRICE_PATTERN.test(value.trim());
