import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createCategory,
  createSubcategory,
  deactivateCategory,
  deactivateSubcategory,
  deleteCategory,
  deleteSubcategory,
  fetchCategories,
  fetchCategoryDetail,
  reactivateCategory,
  reactivateSubcategory,
  renameCategory,
  renameSubcategory,
} from "@/services/categories-service";
import { useToast } from "@/components/ui/toast";
import type { CategoryStatusFilter } from "@/types";

const CATEGORIES_KEY = ["categories"] as const;

/**
 * Active categories by default (what transaction forms need); pass "all" to manage.
 * `enabled: false` defers the request, e.g. until a drawer is opened.
 */
export function useCategories(
  status: CategoryStatusFilter = "active",
  { enabled = true }: { enabled?: boolean } = {}
) {
  return useQuery({
    queryKey: [...CATEGORIES_KEY, "list", status],
    queryFn: () => fetchCategories(status),
    enabled,
  });
}

export function useCategoryDetail(id: string) {
  return useQuery({
    queryKey: [...CATEGORIES_KEY, "detail", id],
    queryFn: () => fetchCategoryDetail(id),
  });
}

/**
 * One mutation wrapper for every category/subcategory action: refreshes the category queries
 * and reports the outcome in a toast. The server's message (for example "…Deactivate it
 * instead.") is shown on failure.
 */
function useCategoryMutation<TInput, TResult>(
  mutationFn: (input: TInput) => Promise<TResult>,
  messages: {
    success: string;
    failure: string;
    tone?: "success" | "info";
    /** For deletes: the category whose detail query must be dropped, not refetched (it would 404). */
    deletedId?: (input: TInput) => string;
  },
) {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn,
    onSuccess: (_result, input) => {
      if (messages.deletedId) {
        queryClient.removeQueries({
          queryKey: [...CATEGORIES_KEY, "detail", messages.deletedId(input)],
        });
      }
      queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY });
      show({ tone: messages.tone ?? "success", title: messages.success });
    },
    onError: (error: Error) =>
      show({ tone: "danger", title: messages.failure, description: error.message }),
  });
}

export const useCreateCategory = () =>
  useCategoryMutation(createCategory, {
    success: "Category created",
    failure: "Could not create category",
  });

export const useRenameCategory = () =>
  useCategoryMutation(renameCategory, {
    success: "Category renamed",
    failure: "Could not rename category",
  });

export const useDeleteCategory = () =>
  useCategoryMutation(deleteCategory, {
    success: "Category deleted",
    failure: "Could not delete category",
    tone: "info",
    deletedId: (id) => id,
  });

export const useDeactivateCategory = () =>
  useCategoryMutation(deactivateCategory, {
    success: "Category deactivated",
    failure: "Could not deactivate category",
  });

export const useReactivateCategory = () =>
  useCategoryMutation(reactivateCategory, {
    success: "Category activated",
    failure: "Could not activate category",
  });

export const useCreateSubcategory = () =>
  useCategoryMutation(createSubcategory, {
    success: "Subcategory added",
    failure: "Could not add subcategory",
  });

export const useRenameSubcategory = () =>
  useCategoryMutation(renameSubcategory, {
    success: "Subcategory renamed",
    failure: "Could not rename subcategory",
  });

export const useDeleteSubcategory = () =>
  useCategoryMutation(deleteSubcategory, {
    success: "Subcategory deleted",
    failure: "Could not delete subcategory",
    tone: "info",
  });

export const useDeactivateSubcategory = () =>
  useCategoryMutation(deactivateSubcategory, {
    success: "Subcategory deactivated",
    failure: "Could not deactivate subcategory",
  });

export const useReactivateSubcategory = () =>
  useCategoryMutation(reactivateSubcategory, {
    success: "Subcategory activated",
    failure: "Could not activate subcategory",
  });
