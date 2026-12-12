import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type { ApiResponse, Category, TransactionType } from "@/types";

export interface CreateCategoryInput {
  name: string;
  type: TransactionType;
}

/** Category as returned by the API: `kind` instead of `type`. */
type ApiCategory = Omit<Category, "type"> & { kind: TransactionType };

function toCategory({ kind, ...rest }: ApiCategory): Category {
  return { ...rest, type: kind };
}

/** Lists active categories (with subcategories), optionally of one kind. */
export async function fetchCategories(type?: TransactionType) {
  const { data } = await api.get<ApiResponse<ApiCategory[]>>(endpoints.categories, {
    params: { status: "active", ...(type ? { kind: type } : {}) },
  });
  return data.data.map(toCategory);
}

export async function createCategory({ name, type }: CreateCategoryInput) {
  const { data } = await api.post<ApiResponse<ApiCategory>>(endpoints.categories, {
    name,
    kind: type,
  });
  return toCategory(data.data);
}

export async function deleteCategory(id: string) {
  const { data } = await api.delete<ApiResponse<ApiCategory>>(endpoints.category(id));
  return toCategory(data.data);
}
