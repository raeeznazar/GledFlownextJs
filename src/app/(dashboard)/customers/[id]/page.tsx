"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Power,
  PowerOff,
  Trash2,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
} from "@/components/ui/Table";
import { EditCustomerModal } from "@/components/features/customers/EditCustomerModal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import {
  useCustomer,
  useDeleteCustomer,
  useSetCustomerActive,
} from "@/hooks/use-customers";
import { useTransactions } from "@/hooks/use-transactions";
import { formatCurrency, formatDate, formatTime } from "@/lib/utils";

const HISTORY_PAGE_SIZE = 10;

export default function CustomerDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data: customer, isLoading } = useCustomer(params.id);
  const [page, setPage] = useState(1);
  const { data: history, isPlaceholderData } = useTransactions({
    customerId: params.id,
    page,
    limit: HISTORY_PAGE_SIZE,
  });
  const orders = history?.items ?? [];
  const [isEditing, setIsEditing] = useState(false);
  const deleteCustomer = useDeleteCustomer();
  const setActive = useSetCustomerActive();
  const { ask, dialog } = useConfirmAction();

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <p className="text-body text-ink-muted">Customer not found.</p>
        <Button variant="outline" onClick={() => router.push("/customers")}>
          Back to Customers
        </Button>
      </div>
    );
  }

  // The API says which actions this caller may take (permission and current status).
  const canToggleStatus =
    customer.allowedActions?.includes("deactivate") ||
    customer.allowedActions?.includes("reactivate");

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-4">
        <button
          onClick={() => router.push("/customers")}
          aria-label="Back to customers"
          className="flex items-center justify-center rounded-[var(--radius-full)] border border-border bg-card p-2 text-ink-muted transition-colors hover:bg-surface-100 hover:text-ink"
        >
          <ArrowLeft className="size-4" />
        </button>
        <Avatar name={customer.name} size="lg" />
        <h1 className="min-w-0 truncate text-h1 text-ink">{customer.name}</h1>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex flex-col gap-2 p-5">
            <p className="text-body-sm font-medium text-ink-muted">
              Total Sales
            </p>
            <p className="tabular text-h2 text-ink">
              {formatCurrency(customer.totalSpent)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-2 p-5">
            <p className="text-body-sm font-medium text-ink-muted">
              Transactions
            </p>
            <p className="tabular text-h2 text-ink">{customer.totalOrders}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-2 p-5">
            <p className="text-body-sm font-medium text-ink-muted">
              Last Purchase
            </p>
            <p className="tabular text-h2 text-ink">
              {customer.lastOrderAt ? formatDate(customer.lastOrderAt) : "—"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-2 p-5">
            <p className="text-body-sm font-medium text-ink-muted">Status</p>
            <Badge
              tone={customer.status === "active" ? "success" : "warning"}
              className="w-fit capitalize"
            >
              {customer.status}
            </Badge>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-start gap-10 p-6">
          <div className="flex flex-col gap-1">
            <p className="text-caption font-medium uppercase tracking-wider text-ink-muted">
              Phone
            </p>
            <p className="text-body-sm font-medium text-ink">
              {customer.phone}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-caption font-medium uppercase tracking-wider text-ink-muted">
              Email
            </p>
            <p className="text-body-sm font-medium text-ink">
              {customer.email || "—"}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-caption font-medium uppercase tracking-wider text-ink-muted">
              Company
            </p>
            <p className="text-body-sm font-medium text-ink">
              {customer.company || "—"}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-caption font-medium uppercase tracking-wider text-ink-muted">
              Customer Since
            </p>
            <p className="text-body-sm font-medium text-ink">
              {customer.createdAt ? formatDate(customer.createdAt) : "—"}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {canToggleStatus ? (
              <Button
                variant="outline"
                size="sm"
                disabled={setActive.isPending}
                onClick={() => {
                  const activate = customer.status !== "active";
                  ask(
                    activate
                      ? {
                          title: `Reactivate ${customer.name}?`,
                          description:
                            "They can be picked for new transactions again.",
                          tone: "brand",
                          run: (done) =>
                            setActive.mutate(
                              { id: customer.id, active: true },
                              { onSettled: done },
                            ),
                        }
                      : {
                          title: `Deactivate ${customer.name}?`,
                          description:
                            "They stay on past transactions but can no longer be picked for new ones. You can reactivate them later.",
                          tone: "danger",
                          run: (done) =>
                            setActive.mutate(
                              { id: customer.id, active: false },
                              { onSettled: done },
                            ),
                        },
                  );
                }}
              >
                {customer.status === "active" ? (
                  <PowerOff className="size-3.5" aria-hidden />
                ) : (
                  <Power className="size-3.5" aria-hidden />
                )}
                {customer.status === "active" ? "Deactivate" : "Reactivate"}
              </Button>
            ) : null}
            {customer.allowedActions?.includes("delete") ? (
              <Button
                variant="danger"
                size="sm"
                onClick={() =>
                  ask({
                    title: "Delete this customer?",
                    description: `${customer.name} will be permanently removed. Customers with transactions cannot be deleted; deactivate them instead.`,
                    tone: "danger",
                    run: (done) =>
                      deleteCustomer.mutate(customer.id, {
                        onSuccess: () => router.push("/customers"),
                        onSettled: done,
                      }),
                  })
                }
              >
                <Trash2 className="size-3.5" aria-hidden /> Delete
              </Button>
            ) : null}
            {customer.allowedActions?.includes("edit") ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsEditing(true)}
              >
                <Pencil className="size-3.5" aria-hidden /> Edit
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {dialog}
      {isEditing && (
        <EditCustomerModal
          customer={customer}
          onClose={() => setIsEditing(false)}
        />
      )}

      {history && history.total > 0 && (
        <div className="flex flex-col gap-4">
          <h2 className="text-h3 text-ink">Transaction History</h2>
          <div className="bg-card rounded-[var(--radius-md)]">
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeadCell className="w-[220px]">
                    Date &amp; Time
                  </TableHeadCell>
                  <TableHeadCell>Category</TableHeadCell>
                  <TableHeadCell className="w-[120px]">Type</TableHeadCell>
                  <TableHeadCell className="w-[120px] text-right">
                    Amount
                  </TableHeadCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {orders.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="text-ink-muted">
                      {formatDate(t.date)}
                      {t.time ? `, ${formatTime(t.time)}` : ""}
                    </TableCell>
                    <TableCell>
                      <span className="font-semibold">{t.categoryName}</span>
                      {t.subCategoryName && t.subCategoryName !== "—" && (
                        <span className="block text-caption text-ink-muted">
                          {t.subCategoryName}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge tone={t.type === "income" ? "success" : "warning"}>
                        {t.type === "income" ? "Income" : "Expense"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {formatCurrency(t.amount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between">
            <p className="text-body-sm text-ink-muted">
              Showing {(page - 1) * HISTORY_PAGE_SIZE + 1}–
              {Math.min(page * HISTORY_PAGE_SIZE, history.total)} of{" "}
              {history.total}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="icon"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                disabled={isPlaceholderData || page >= history.totalPages}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
