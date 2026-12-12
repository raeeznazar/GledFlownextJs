import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type {
  ApiResponse,
  Category,
  CategoryDetail,
  CategoryStatusFilter,
  Subcategory,
} from "@/types";

export interface CreateCategoryInput {
  name: string;
  /** Names of the subcategories to create together with the category. */
  subcategories: string[];
}

/** Lists categories with their subcategories; only active ones unless `status` says otherwise. */
export async function fetchCategories(status: CategoryStatusFilter = "active") {
  const { data } = await api.get<ApiResponse<Category[]>>(endpoints.categories, {
    params: { status },
  });
  return data.data;
}

export async function fetchCategoryDetail(id: string) {
  const { data } = await api.get<ApiResponse<CategoryDetail>>(endpoints.category(id));
  return data.data;
}

export async function createCategory(input: CreateCategoryInput) {
  const { data } = await api.post<ApiResponse<Category>>(endpoints.categories, input);
  return data.data;
}

export async function renameCategory({ id, name }: { id: string; name: string }) {
  const { data } = await api.patch<ApiResponse<Category>>(endpoints.category(id), { name });
  return data.data;
}

/** Hard delete; the API answers 409 when records reference the category (deactivate instead). */
export async function deleteCategory(id: string) {
  const { data } = await api.delete<ApiResponse<{ id: string; name: string }>>(
    endpoints.category(id),
  );
  return data.data;
}

export async function deactivateCategory(id: string) {
  const { data } = await api.post<ApiResponse<Category>>(endpoints.categoryDeactivate(id));
  return data.data;
}

export async function reactivateCategory(id: string) {
  const { data } = await api.post<ApiResponse<Category>>(endpoints.categoryReactivate(id));
  return data.data;
}

export async function createSubcategory({ categoryId, name }: { categoryId: string; name: string }) {
  const { data } = await api.post<ApiResponse<Subcategory>>(
    endpoints.categorySubcategories(categoryId),
    { name },
  );
  return data.data;
}

export async function renameSubcategory({ id, name }: { id: string; name: string }) {
  const { data } = await api.patch<ApiResponse<Subcategory>>(endpoints.subcategory(id), { name });
  return data.data;
}

export async function deleteSubcategory(id: string) {
  const { data } = await api.delete<ApiResponse<{ id: string; name: string }>>(
    endpoints.subcategory(id),
  );
  return data.data;
}

export async function deactivateSubcategory(id: string) {
  const { data } = await api.post<ApiResponse<Subcategory>>(endpoints.subcategoryDeactivate(id));
  return data.data;
}

export async function reactivateSubcategory(id: string) {
  const { data } = await api.post<ApiResponse<Subcategory>>(endpoints.subcategoryReactivate(id));
  return data.data;
}
