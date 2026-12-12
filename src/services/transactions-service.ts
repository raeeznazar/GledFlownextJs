import { api } from "@/services/api/axios";
import { endpoints } from "@/services/api/endpoints";
import type { ApiResponse, Paginated, Transaction, TransactionStatus, TransactionType } from "@/types";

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
  type: TransactionType;
  /** Required for income; optional for an expense. */
  categoryId?: string;
  subcategoryId?: string;
  /** Optional catalogue item; must belong to the chosen category and subcategory. */
  itemId?: string;
  customerId?: string;
  paymentMethodId: string;
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  /** Local clock time, `HH:mm` or `HH:mm:ss`. */
  time: string;
  /** Income: units sold. */
  quantity: number;
  /** Income: price per unit. */
  unitPrice: string;
  /** Income: rupees taken off the subtotal, a decimal string such as `"50.00"`. */
  discountAmount: string;
  /** Expense: the amount paid, a decimal string. */
  amount: string;
  /** Expense: who was paid. */
  payeeName?: string;
  remarks?: string;
  printBill: boolean;
}

/** Response of TXN-02; only the identifiers are used by the UI. */
export interface CreatedTransaction {
  id: string;
  referenceNo: string;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/**
 * Combines a local day and clock time into the ISO-8601 instant the API expects,
 * with the browser's UTC offset (e.g. `2026-12-12T10:30:00+05:30`).
 */
export function buildOccurredAt(date: string, time: string): string {
  const clock = time.length === 5 ? `${time}:00` : time;
  const offsetMinutes = -new Date(`${date}T${clock}`).getTimezoneOffset();
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  return `${date}T${clock}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Maps the form to the TXN-02 body; income and expense take different fields. */
export function toCreateBody(input: CreateTransactionInput): Record<string, unknown> {
  const common = {
    type: input.type,
    occurredAt: buildOccurredAt(input.date, input.time),
    categoryId: input.categoryId ?? null,
    subcategoryId: input.subcategoryId ?? null,
    paymentMethodId: input.paymentMethodId,
    remarks: input.remarks || null,
  };
  if (input.type === "expense") {
    return { ...common, amount: input.amount, payeeName: input.payeeName || null };
  }
  return {
    ...common,
    customerId: input.customerId ?? null,
    itemId: input.itemId ?? null,
    quantity: String(input.quantity),
    unitPrice: input.unitPrice,
    discountAmount: input.discountAmount,
    printBill: input.printBill,
  };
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
  subcategory: { id: string; name: string } | null;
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
    subCategoryName: dto.subcategory?.name ?? "—",
    type: dto.type,
    status: dto.status,
    amount: dto.total,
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

/** TXN-03 detail (`GET /api/transactions/:id`): money as decimal strings. */
export interface TransactionDetail {
  id: string;
  referenceNo: string;
  type: TransactionType;
  status: TransactionStatus;
  occurredAt: string;
  category: { id: string; name: string } | null;
  subcategory: { id: string; name: string } | null;
  item: { id: string; name: string } | null;
  customer: { id: string; name: string } | null;
  payeeName: string | null;
  quantity: string;
  unitPrice: string;
  subtotal: string;
  discountAmount: string;
  total: string;
  paymentMethod: { id: string; name: string } | null;
  reason: string | null;
  remarks: string | null;
  printBill: boolean;
  recordedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  updatedBy: { id: string; name: string } | null;
  editCount: number;
  /** Optimistic-concurrency token; echoed back on cancel. */
  version: number;
  refundSummary: { refundedAmount: string; refundableAmount: string } | null;
  refunds: {
    id: string;
    referenceNo: string;
    amount: string;
    status: string;
    occurredAt: string;
    reason: string | null;
  }[];
  originalTransaction: { id: string; referenceNo: string; total: string; occurredAt: string } | null;
  cancellation: {
    cancelledAt: string | null;
    cancelledBy: { id: string; name: string } | null;
    reason: string | null;
  } | null;
  allowedActions: string[];
}

export async function fetchTransaction(id: string) {
  const { data } = await api.get<ApiResponse<TransactionDetail>>(endpoints.transaction(id));
  return data.data;
}

export interface CancelTransactionInput {
  reason: string;
  version: number;
}

/** TXN-05 (`POST /api/transactions/:id/cancel`): a mandatory reason; the transaction is kept, not deleted. */
export async function cancelTransaction(id: string, input: CancelTransactionInput) {
  const { data } = await api.post<ApiResponse<TransactionDetail>>(endpoints.transactionCancel(id), input);
  return data.data;
}

/** TXN-02. A fresh `Idempotency-Key` per call: a network retry of the same call reuses it. */
export async function createTransaction(input: CreateTransactionInput) {
  const { data } = await api.post<ApiResponse<CreatedTransaction>>(endpoints.transactions, toCreateBody(input), { headers: { "Idempotency-Key": crypto.randomUUID() } });
  return data.data;
}

/** TXN-04 body for an expense: the whole editable form, guarded by the row `version`. */
export interface EditExpenseInput {
  version: number;
  categoryId: string | null;
  subcategoryId: string | null;
  paymentMethodId: string;
  /** A decimal string such as `"120.50"`. */
  amount: string;
  payeeName: string | null;
  remarks: string | null;
}

/** TXN-04 (`PATCH /api/transactions/:id`): optimistic-locked edit of an expense. */
export async function editExpense(id: string, input: EditExpenseInput) {
  const { data } = await api.patch<ApiResponse<TransactionDetail>>(endpoints.transaction(id), input);
  return data.data;
}

export async function deleteTransaction(id: string) {
  const { data } = await api.delete<ApiResponse<Transaction>>(endpoints.transaction(id));
  return data.data;
}
