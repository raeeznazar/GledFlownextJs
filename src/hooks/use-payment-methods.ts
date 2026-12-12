import { useQuery } from "@tanstack/react-query";
import { fetchPaymentMethods } from "@/services/lookups-service";

/** `enabled: false` defers the request, e.g. until a drawer is opened. */
export function usePaymentMethods({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["lookups", "payment-methods"],
    queryFn: fetchPaymentMethods,
    enabled,
  });
}
