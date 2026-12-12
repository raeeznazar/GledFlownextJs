import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type { ApiResponse } from "@/types";

export interface PaymentMethodOption {
  id: string;
  name: string;
  sortOrder: number;
}

/** The part of `GET /lookups` (LKP-01) the app uses so far. */
interface LookupsDto {
  paymentMethods: PaymentMethodOption[];
}

/** Active payment methods, available to any signed-in user (unlike the manage-only PAY-01 list). */
export async function fetchPaymentMethods(): Promise<PaymentMethodOption[]> {
  const { data } = await api.get<ApiResponse<LookupsDto>>(endpoints.lookups);
  return [...data.data.paymentMethods].sort((a, b) => a.sortOrder - b.sortOrder);
}
