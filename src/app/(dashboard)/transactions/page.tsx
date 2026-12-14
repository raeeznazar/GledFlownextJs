"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCan } from "@/hooks/use-can";
import { Minus, Plus, Search, ChevronLeft, ChevronRight, Upload } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { DateRangePicker, toDay, type DayRange } from "@/components/ui/DateRangePicker";
import { Table, TableBody, TableCell, TableHead, TableHeadCell, TableRow } from "@/components/ui/Table";
import { SkeletonRow } from "@/components/ui/Skeleton";
import { ExpenseModal } from "@/components/features/transactions/ExpenseModal";
import { AddTransactionModal } from "@/components/features/transactions/AddTransactionModal";
import { TypeTotalPill } from "@/components/features/transactions/TypeTotalPill";
import { ImportTransactionsModal } from "@/components/features/transactions/ImportTransactionsModal";
import { useTransactions } from "@/hooks/use-transactions";
import { useCategories } from "@/hooks/use-categories";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { TransactionStatus, TransactionType } from "@/types";

const STATUS_LABEL: Record<TransactionStatus, string> = {
  completed: "Completed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

const STATUS_TONE: Record<TransactionStatus, "success" | "warning" | "danger"> = {
  completed: "success",
  partially_refunded: "warning",
  refunded: "warning",
  cancelled: "danger",
};

export default function TransactionsPage() {
  return (
    <Suspense>
      <TransactionsContent />
    </Suspense>
  );
}

/** `?date=today` (dashboard "Show more") preselects today's range. */
function initialRange(date: string | null): DayRange {
  if (date !== "today") return {};
  const today = toDay(new Date());
  return { from: today, to: today };
}

function TransactionsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const can = useCan();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q);
  const [type, setType] = useState<TransactionType | "">("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState<TransactionStatus | "">("");
  const [range, setRange] = useState<DayRange>(() => initialRange(searchParams.get("date")));
  const [addOpen, setAddOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const limit = 10;
  // Each sheet holds one type, so either create permission is enough to open the import.
  const canImport = can("transaction:create") || can("expense:create");

  const { data, isLoading, isPlaceholderData } = useTransactions({
    page,
    limit,
    q: debouncedQ || undefined,
    type: type || undefined,
    categoryId: categoryId || undefined,
    status: status || undefined,
    dateFrom: range.from,
    dateTo: range.to,
  });
  const { data: categories } = useCategories();
  const selectedCategory = categories?.find((c) => c.id === categoryId);

  return (
    <>
      <PageHeader
        title="All Transactions"
        description="View, filter, and track all printing orders and expenses."
        action={
          <div className="flex items-center gap-2">
            {data?.typeTotal ? (
              <TypeTotalPill total={data.typeTotal} categoryName={selectedCategory?.name} />
            ) : null}
            {canImport ? (
              <Button
                variant="outline"
                leftIcon={<Upload className="size-4" />}
                onClick={() => setImportOpen(true)}
              >
                Import
              </Button>
            ) : null}
            {can("expense:create") ? (
              <Button
                variant="outline"
                leftIcon={<Minus className="size-4" />}
                onClick={() => setExpenseOpen(true)}
              >
                Add Expense
              </Button>
            ) : null}
            {can("transaction:create") ? (
              <Button leftIcon={<Plus className="size-4" />} onClick={() => setAddOpen(true)}>
                Add Transaction
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44">
          <Select
            value={type}
            onChange={(e) => {
              setType(e.target.value as TransactionType | "");
              setPage(1);
            }}
            placeholder="Type: All"
            options={[
              { value: "", label: "Type: All" },
              { value: "income", label: "Income" },
              { value: "expense", label: "Expense" },
            ]}
          />
        </div>
        <div className="w-52">
          <Select
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setPage(1);
            }}
            placeholder="Category: All"
            options={[
              { value: "", label: "Category: All" },
              ...(categories ?? []).map((c) => ({
                value: c.id,
                label: c.name,
              })),
            ]}
          />
        </div>
        <div className="w-48">
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as TransactionStatus | "");
              setPage(1);
            }}
            placeholder="Status: All"
            options={[
              { value: "", label: "Status: All" },
              ...Object.entries(STATUS_LABEL).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
        </div>
        <DateRangePicker
          className="w-64"
          value={range}
          onChange={(next) => {
            setRange(next);
            setPage(1);
          }}
        />
        <div className="ml-auto w-full max-w-[260px]">
          <Input
            placeholder="Search transactions…"
            leftIcon={<Search />}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      <div className="bg-card rounded-[var(--radius-md)]">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeadCell className="w-[90px]">Time</TableHeadCell>
              <TableHeadCell className="w-[130px]">Date</TableHeadCell>
              <TableHeadCell>Customer</TableHeadCell>
              <TableHeadCell>Category</TableHeadCell>
              <TableHeadCell>Sub Category</TableHeadCell>
              <TableHeadCell className="w-[110px]">Type</TableHeadCell>
              <TableHeadCell className="w-[150px]">Status</TableHeadCell>
              <TableHeadCell className="w-[120px] text-right">Amount</TableHeadCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={8}>
                    <SkeletonRow cols={8} />
                  </td>
                </tr>
              ))
            ) : data?.items.length ? (
              data.items.map((t) => (
                <TableRow key={t.id} className="cursor-pointer" onClick={() => router.push(`/transactions/${t.id}`)}>
                  <TableCell className="text-ink-muted">{t.time}</TableCell>
                  <TableCell className="text-ink-muted">
                    <Link
                      href={`/transactions/${t.id}`}
                      className="hover:text-ink focus-visible:underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {formatDate(t.date)}
                    </Link>
                  </TableCell>
                  <TableCell className="font-semibold">{t.customerName}</TableCell>
                  <TableCell className="text-ink-muted">{t.categoryName}</TableCell>
                  <TableCell className="text-ink-muted">{t.subCategoryName}</TableCell>
                  <TableCell>
                    <Badge tone={t.type === "income" ? "success" : "warning"}>{t.type === "income" ? "Income" : "Expense"}</Badge>
                  </TableCell>
                  <TableCell>{t.status && <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(t.amount)}</TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-ink-muted">
                  No transactions match your filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {data && data.total > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-body-sm text-ink-muted">
            Showing {(page - 1) * limit + 1}–{Math.min(page * limit, data.total)} of {data.total}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Previous page">
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="outline" size="icon" disabled={isPlaceholderData || page >= data.totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      <AddTransactionModal open={addOpen} onClose={() => setAddOpen(false)} />
      <ExpenseModal open={expenseOpen} onClose={() => setExpenseOpen(false)} />
      {importOpen ? <ImportTransactionsModal open onClose={() => setImportOpen(false)} /> : null}
    </>
  );
}
