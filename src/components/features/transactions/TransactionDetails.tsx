"use client";

import { useState, type ReactNode } from "react";
import Decimal from "decimal.js";
import {
  ArrowDown,
  ArrowUp,
  Banknote,
  Check,
  Copy,
  CreditCard,
  Globe,
  Landmark,
  Pencil,
  Trash2,
  Undo2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { CancelTransactionModal } from "@/components/features/transactions/CancelTransactionModal";
import { ExpenseModal } from "@/components/features/transactions/ExpenseModal";
import { useCan } from "@/hooks/use-can";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { useDeleteTransaction, useTransaction } from "@/hooks/use-transactions";
import { formatCurrencyExact, formatDateTime } from "@/lib/utils";

const STATUS_LABEL: Record<string, string> = {
  completed: "Completed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

const STATUS_TONE: Record<string, "success" | "warning" | "danger"> = {
  completed: "success",
  partially_refunded: "warning",
  refunded: "warning",
  cancelled: "danger",
};

const COPIED_RESET_MS = 1500;
/** Permission needed to see the Refund button; it also requires `allowedActions` to include "refund". */
const CAN_SEE_REFUND = "transaction:refund";
/** Incomes and refunds are governed by `transaction:*`, expenses by `expense:*`. */
const PERMISSIONS = {
  income: {
    cancel: "transaction:cancel_own|transaction:cancel_all",
    delete: "transaction:delete",
    edit: "transaction:edit_own|transaction:edit_all",
  },
  expense: {
    cancel: "expense:cancel_own|expense:cancel_all",
    delete: "expense:delete",
    edit: "expense:edit_own|expense:edit_all",
  },
} as const;

/** Icon for a payment method, picked by its name; unknown methods get a card. */
function PaymentMethodIcon({ name }: { name: string }) {
  const key = name.trim().toLowerCase();
  const Icon =
    key === "cash"
      ? Banknote
      : key === "online"
        ? Globe
        : key === "cheque" || key === "check" || key.includes("bank")
          ? Landmark
          : CreditCard;
  return <Icon className="size-4 text-ink-muted" aria-hidden />;
}

/** `Ref INC-2026-000003` pill with a copy button. */
function ReferenceChip({ referenceNo }: { referenceNo: string }) {
  const [isCopied, setIsCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(referenceNo);
    } catch {
      // Clipboard access can be blocked (insecure origin, permissions); nothing to recover.
      return;
    }
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), COPIED_RESET_MS);
  };

  return (
    <span className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-card px-3 py-1.5 text-caption text-ink-muted">
      Ref
      <span className="font-mono text-body-sm text-ink">{referenceNo}</span>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copy reference number"
        className="text-ink-muted transition-colors hover:text-ink"
      >
        {isCopied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      </button>
    </span>
  );
}

const money = (value: string): string => formatCurrencyExact(value);

/** Stacked label over value: sits in a grid so the page fills its width. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className="text-body-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

function Row({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div
      className={`flex items-center justify-between py-2 text-body-sm ${strong ? "font-semibold text-ink" : "text-ink-muted"}`}
    >
      <dt>{label}</dt>
      <dd className="tabular text-ink">{children}</dd>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export interface TransactionDetailsProps {
  transactionId: string;
  onBack: () => void;
}

export function TransactionDetails({ transactionId, onBack }: TransactionDetailsProps) {
  const { data, isLoading, isError, refetch } = useTransaction(transactionId);
  const can = useCan();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const deleteTransaction = useDeleteTransaction();
  const { ask, dialog } = useConfirmAction();

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  if (isError || !data) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-body text-ink-muted">Could not load this transaction.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onBack}>
            Back to Transactions
          </Button>
          <Button variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const canRefund = data.allowedActions.includes("refund");
  const isExpense = data.type === "expense";
  const keys = PERMISSIONS[isExpense ? "expense" : "income"];
  const canCancel = data.allowedActions.includes("cancel") && can(keys.cancel);
  // Only expenses have an edit form; the API also hides edit on a cancelled row.
  const canEdit = isExpense && data.allowedActions.includes("edit") && can(keys.edit);
  const noun = isExpense ? "expense" : "transaction";
  const hasDiscount = new Decimal(data.discountAmount).gt(0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-h2 tabular text-ink">{money(data.total)}</p>
          <Badge tone={data.type === "expense" ? "warning" : "success"} className="capitalize">
            {data.type === "expense" ? (
              <ArrowUp className="size-3" aria-hidden />
            ) : (
              <ArrowDown className="size-3" aria-hidden />
            )}
            {data.type}
          </Badge>
          <Badge tone={STATUS_TONE[data.status] ?? "neutral"} dot>
            {STATUS_LABEL[data.status] ?? data.status}
          </Badge>
          <ReferenceChip referenceNo={data.referenceNo} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <Button variant="outline" leftIcon={<Pencil className="size-4" />} onClick={() => setEditOpen(true)}>
              Edit
            </Button>
          ) : null}
          {canCancel ? (
            <Button variant="outline" leftIcon={<XCircle className="size-4" />} onClick={() => setCancelOpen(true)}>
              Cancel {noun}
            </Button>
          ) : null}
          {can(keys.delete) ? (
            <Button
              variant="danger"
              leftIcon={<Trash2 className="size-4" />}
              onClick={() =>
                ask({
                  title: `Delete this ${noun}?`,
                  description: `${data.referenceNo} will be permanently removed. This cannot be undone.`,
                  tone: "danger",
                  run: (done) =>
                    deleteTransaction.mutate(data.id, {
                      onSuccess: onBack,
                      onSettled: done,
                    }),
                })
              }
            >
              Delete
            </Button>
          ) : null}
          {/* Refund has no action yet. Shown only when the API allows it and the caller has the permission. */}
          {canRefund && can(CAN_SEE_REFUND) ? (
            <Button variant="outline" leftIcon={<Undo2 className="size-4" />}>
              Refund
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Panel title="Details">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
              <Detail label="Date & time">{formatDateTime(data.occurredAt)}</Detail>
              {isExpense ? (
                data.payeeName ? <Detail label="Paid to">{data.payeeName}</Detail> : null
              ) : (
                <Detail label="Customer">{data.customer?.name ?? "Walk-in"}</Detail>
              )}
              <Detail label="Payment method">
                {data.paymentMethod ? (
                  <span className="inline-flex items-center gap-2">
                    <PaymentMethodIcon name={data.paymentMethod.name} />
                    {data.paymentMethod.name}
                  </span>
                ) : (
                  "—"
                )}
              </Detail>
              <Detail label="Category">{data.category?.name ?? "—"}</Detail>
              <Detail label="Sub category">{data.subcategory?.name ?? "—"}</Detail>
              {isExpense ? null : <Detail label="Item">{data.item?.name ?? "—"}</Detail>}
              <Detail label="Recorded by">{data.recordedBy?.name ?? "—"}</Detail>
              {isExpense ? null : <Detail label="Print bill">{data.printBill ? "Yes" : "No"}</Detail>}
              {data.reason || data.remarks ? (
                <div className="col-span-full grid gap-5 border-t border-border pt-5">
                  {data.reason ? <Detail label="Reason">{data.reason}</Detail> : null}
                  {data.remarks ? <Detail label="Remarks">{data.remarks}</Detail> : null}
                </div>
              ) : null}
            </dl>
          </Panel>

          {data.refunds.length > 0 ? (
            <Panel title="Refunds">
              <dl className="divide-y divide-border">
                {data.refunds.map(refund => (
                  <Row key={refund.id} label={`${refund.referenceNo} · ${formatDateTime(refund.occurredAt)}`}>
                    {money(refund.amount)}
                  </Row>
                ))}
              </dl>
            </Panel>
          ) : null}

          {data.originalTransaction ? (
            <Panel title="Original transaction">
              <dl className="grid grid-cols-3 gap-6">
                <Detail label="Reference">{data.originalTransaction.referenceNo}</Detail>
                <Detail label="Date">{formatDateTime(data.originalTransaction.occurredAt)}</Detail>
                <Detail label="Total">{money(data.originalTransaction.total)}</Detail>
              </dl>
            </Panel>
          ) : null}

          {data.cancellation ? (
            <Panel title="Cancellation">
              <dl className="grid grid-cols-3 gap-6">
                <Detail label="Cancelled at">
                  {data.cancellation.cancelledAt ? formatDateTime(data.cancellation.cancelledAt) : "—"}
                </Detail>
                <Detail label="Cancelled by">{data.cancellation.cancelledBy?.name ?? "—"}</Detail>
                <Detail label="Reason">{data.cancellation.reason ?? "—"}</Detail>
              </dl>
            </Panel>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Amount">
            <dl className="divide-y divide-border">
              {isExpense ? null : (
                <Row label={`${data.quantity} × ${money(data.unitPrice)}`}>{money(data.subtotal)}</Row>
              )}
              {hasDiscount ? <Row label="Discount">− {money(data.discountAmount)}</Row> : null}
              <Row label={isExpense ? "Amount" : "Total"} strong>
                {money(data.total)}
              </Row>
              {data.refundSummary ? (
                <>
                  <Row label="Refunded">{money(data.refundSummary.refundedAmount)}</Row>
                  <Row label="Refundable">{money(data.refundSummary.refundableAmount)}</Row>
                </>
              ) : null}
            </dl>
          </Panel>
          <p className="text-caption text-ink-muted">
            Created {formatDateTime(data.createdAt)}
            {data.editCount > 0
              ? ` · edited ${data.editCount}× by ${data.updatedBy?.name ?? "—"}, last ${formatDateTime(data.updatedAt)}`
              : ""}
          </p>
        </div>
      </div>
      {editOpen ? <ExpenseModal open expense={data} onClose={() => setEditOpen(false)} /> : null}
      {cancelOpen ? (
        <CancelTransactionModal
          transactionId={data.id}
          referenceNo={data.referenceNo}
          version={data.version}
          onClose={() => setCancelOpen(false)}
        />
      ) : null}
      {dialog}
    </div>
  );
}
