import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type { ApiResponse, Customer, Paginated } from "@/types";

export interface CustomerQuery {
  page?: number;
  limit?: number;
  q?: string;
  status?: Customer["status"];
}

export interface CreateCustomerInput {
  name: string;
  phone: string;
  email?: string;
  company?: string;
  address?: string;
  notes?: string;
}

/** Customer as returned by the API: purchase figures are nested under `stats`. */
interface ApiCustomer
  extends Omit<Customer, "totalSpent" | "totalOrders" | "lastOrderAt" | "email" | "notes" | "createdAt"> {
  email: string | null;
  /** Omitted when the caller lacks `transaction:view_all`. */
  stats?: {
    totalPurchases: string;
    transactionCount: number;
    lastPurchaseAt: string | null;
  };
  notes?: string | null;
  createdAt?: string;
}

function toCustomer({ stats, email, notes, createdAt, ...rest }: ApiCustomer): Customer {
  return {
    ...rest,
    email: email ?? undefined,
    notes: notes ?? undefined,
    createdAt: createdAt ?? "",
    totalSpent: Number(stats?.totalPurchases ?? 0),
    totalOrders: stats?.transactionCount ?? 0,
    lastOrderAt: stats?.lastPurchaseAt ?? null,
  };
}

export async function fetchCustomers({ q, ...query }: CustomerQuery = {}) {
  const { data } = await api.get<ApiResponse<ApiCustomer[]>>(endpoints.customers, {
    params: { ...query, search: q },
  });
  const result: Paginated<Customer> = {
    items: data.data.map(toCustomer),
    page: data.meta?.page ?? 1,
    limit: data.meta?.limit ?? 10,
    total: data.meta?.total ?? data.data.length,
    totalPages: data.meta?.totalPages ?? 1,
  };
  return result;
}

export async function fetchCustomer(id: string) {
  const { data } = await api.get<ApiResponse<ApiCustomer>>(endpoints.customer(id));
  return toCustomer(data.data);
}

export async function createCustomer(input: CreateCustomerInput) {
  const { data } = await api.post<ApiResponse<Customer>>(endpoints.customers, input);
  return data.data;
}

export async function updateCustomer(id: string, input: Partial<CreateCustomerInput & { status: Customer["status"] }>) {
  const { data } = await api.put<ApiResponse<Customer>>(endpoints.customer(id), input);
  return data.data;
}

export async function deleteCustomer(id: string) {
  const { data } = await api.delete<ApiResponse<Customer>>(endpoints.customer(id));
  return data.data;
}
