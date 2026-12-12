import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createItem,
  deactivateItem,
  deleteItem,
  fetchItem,
  fetchItemOptions,
  fetchItems,
  reactivateItem,
  updateItem,
  type ItemQuery,
} from "@/services/items-service";
import { useToast } from "@/components/ui/toast";

const ITEMS_KEY = ["items"] as const;

export function useItems(query: ItemQuery) {
  return useQuery({
    queryKey: [...ITEMS_KEY, "list", query],
    queryFn: () => fetchItems(query),
    placeholderData: (previous) => previous,
  });
}

export function useItem(id: string) {
  return useQuery({
    queryKey: [...ITEMS_KEY, "detail", id],
    queryFn: () => fetchItem(id),
  });
}

/** `enabled: false` defers the request, e.g. until a drawer is opened. */
export function useItemOptions({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [...ITEMS_KEY, "options"],
    queryFn: fetchItemOptions,
    enabled,
    // A user without the item permission simply gets no picker; do not hammer the API.
    retry: false,
  });
}

/** One wrapper for every item action: refreshes item queries and reports the outcome in a toast. */
function useItemMutation<TInput>(
  mutationFn: (input: TInput) => Promise<unknown>,
  messages: { success: string; failure: string },
) {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ITEMS_KEY });
      show({ tone: "success", title: messages.success });
    },
    onError: (error: Error) =>
      show({ tone: "danger", title: messages.failure, description: error.message }),
  });
}

export const useCreateItem = () =>
  useItemMutation(createItem, { success: "Product created", failure: "Could not create product" });

export const useUpdateItem = () =>
  useItemMutation(updateItem, { success: "Product updated", failure: "Could not update product" });

export const useDeleteItem = () =>
  useItemMutation(deleteItem, { success: "Product deleted", failure: "Could not delete product" });

export const useDeactivateItem = () =>
  useItemMutation(deactivateItem, {
    success: "Product disabled",
    failure: "Could not disable product",
  });

export const useReactivateItem = () =>
  useItemMutation(reactivateItem, {
    success: "Product enabled",
    failure: "Could not enable product",
  });
