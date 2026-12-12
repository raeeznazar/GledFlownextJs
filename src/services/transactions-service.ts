import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type {
  ApiResponse,
  Paginated,
  Transaction,
  TransactionStatus,
  TransactionType,
} from "@/types";

export interface TransactionQuery {
  page?: number;
  limit?: number;
  q?: string;
  type?: TransactionType;
  categoryId?: string;
  customerId?: string;
  status?: TransactionStatus;
  /** Inclusive `YYYY-MM-DD` bounds. */
  dateFrom?: string;
  dateTo?: string;
  sort?: string;
}

export interface CreateTransactionInput {
  customerId?: string;
  customerName: string;
  categoryId: string;
  type: TransactionType;
  amount: number;
  note?: string;
  date?: string;
}

/** TXN-01 list item (`GET /api/transactions`). */
interface TransactionListItemDto {
  id: string;
  type: TransactionType;
  status: TransactionStatus;
  /** ISO-8601 with the business time zone offset. */
  occurredAt: string;
  total: string;
  category: { id: string; name: string } | null;
  customer: { id: string; name: string } | null;
  payeeName: string | null;
}

function toTransaction(dto: TransactionListItemDto): Transaction {
  return {
    id: dto.id,
    date: dto.occurredAt.slice(0, 10),
    time: dto.occurredAt.slice(11, 16),
    customerId: dto.customer?.id ?? null,
    customerName: dto.customer?.name ?? dto.payeeName ?? "—",
    categoryId: dto.category?.id ?? "",
    categoryName: dto.category?.name ?? "—",
    type: dto.type,
    status: dto.status,
    amount: Number(dto.total),
    createdAt: dto.occurredAt,
  };
}

export async function fetchTransactions(query: TransactionQuery = {}) {
  const { q, ...rest } = query;
  const { data } = await api.get<ApiResponse<TransactionListItemDto[]>>(endpoints.transactions, {
    params: { ...rest, ...(q ? { search: q } : {}) },
  });
  const result: Paginated<Transaction> = {
    items: data.data.map(toTransaction),
    page: data.meta?.page ?? 1,
    limit: data.meta?.limit ?? 10,
    total: data.meta?.total ?? data.data.length,
    totalPages: data.meta?.totalPages ?? 1,
  };
  return result;
}

export async function fetchTransaction(id: string) {
  const { data } = await api.get<ApiResponse<Transaction>>(endpoints.transaction(id));
  return data.data;
}

export async function createTransaction(input: CreateTransactionInput) {
  const { data } = await api.post<ApiResponse<Transaction>>(endpoints.transactions, input);
  return data.data;
}

export async function updateTransaction(id: string, input: Partial<CreateTransactionInput>) {
  const { data } = await api.put<ApiResponse<Transaction>>(endpoints.transaction(id), input);
  return data.data;
}

export async function deleteTransaction(id: string) {
  const { data } = await api.delete<ApiResponse<Transaction>>(endpoints.transaction(id));
  return data.data;
}
