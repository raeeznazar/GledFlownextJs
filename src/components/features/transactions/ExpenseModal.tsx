"use client";

import { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { Drawer } from "@/components/ui/Drawer";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Select } from "@/components/ui/Select";
import { useCategories } from "@/hooks/use-categories";
import { usePaymentMethods } from "@/hooks/use-payment-methods";
import { useCreateTransaction, useEditExpense } from "@/hooks/use-transactions";
import type { TransactionDetail } from "@/services/transactions-service";
import { decimalInputError } from "@/lib/decimal-input";
import { PAYEE_MAX_LENGTH, REMARKS_MAX_LENGTH, sanitizeFreeText } from "@/lib/text-input";
import { toDay } from "@/components/ui/DatePicker";
import { toTimeString } from "@/components/ui/TimePicker";

/**
 * Adds an expense, or edits `expense` when given. Mount it only while open when editing, so the
 * fields start from the expense being edited.
 */
export function ExpenseModal({
  open,
  onClose,
  expense,
}: {
  open: boolean;
  onClose: () => void;
  expense?: TransactionDetail;
}) {
  const isEdit = expense !== undefined;
  // Fetched only once the drawer is opened, not when the page that hosts it loads.
  const { data: categories } = useCategories("active", { enabled: open });
  const { data: paymentMethods } = usePaymentMethods({ enabled: open });

  const [categoryId, setCategoryId] = useState(expense?.category?.id ?? "");
  const [subcategoryId, setSubcategoryId] = useState(expense?.subcategory?.id ?? "");
  const [paymentMethodId, setPaymentMethodId] = useState(expense?.paymentMethod?.id ?? "");
  // Kept as the text being typed, as in the income form.
  const [amountText, setAmountText] = useState(expense ? new Decimal(expense.total).toFixed() : "");
  const [payeeName, setPayeeName] = useState(expense?.payeeName ?? "");
  const [remarks, setRemarks] = useState(expense?.remarks ?? "");

  const subcategories = useMemo(
    () =>
      categories
        ?.find((c) => c.id === categoryId)
        ?.subcategories.filter((s) => s.status === "active") ?? [],
    [categories, categoryId],
  );

  // The method that will be submitted: the chosen one, else the first (shown as selected).
  const selectedPaymentMethod =
    paymentMethods?.find((m) => m.id === paymentMethodId) ?? paymentMethods?.[0];

  const amountError = decimalInputError(amountText, { maxDecimals: 2, allowZero: false });
  const isAmountValid = amountText.trim() !== "" && amountError === null;

  const createExpense = useCreateTransaction();
  const editExpense = useEditExpense();
  const isPending = createExpense.isPending || editExpense.isPending;

  const handleClose = () => {
    setCategoryId("");
    setSubcategoryId("");
    setPaymentMethodId("");
    setAmountText("");
    setPayeeName("");
    setRemarks("");
    onClose();
  };

  const handleSubmit = () => {
    if (!selectedPaymentMethod || !isAmountValid) return;
    if (expense) {
      editExpense.mutate(
        {
          id: expense.id,
          input: {
            version: expense.version,
            categoryId: categoryId || null,
            subcategoryId: subcategoryId || null,
            paymentMethodId: selectedPaymentMethod.id,
            amount: new Decimal(amountText.trim()).toFixed(2),
            payeeName: payeeName.trim() || null,
            remarks: remarks.trim() || null,
          },
        },
        { onSuccess: handleClose },
      );
      return;
    }
    const now = new Date();
    createExpense.mutate(
      {
        type: "expense",
        categoryId: categoryId || undefined,
        subcategoryId: subcategoryId || undefined,
        paymentMethodId: selectedPaymentMethod.id,
        date: toDay(now),
        time: toTimeString(now),
        quantity: 1,
        unitPrice: "0",
        discountAmount: "0.00",
        amount: new Decimal(amountText.trim()).toFixed(2),
        payeeName: payeeName.trim() || undefined,
        remarks: remarks.trim() || undefined,
        printBill: false,
      },
      { onSuccess: handleClose },
    );
  };

  return (
    <Drawer
      open={open}
      onClose={handleClose}
      title={isEdit ? "Edit Expense" : "Add Expense"}
      width={560}
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            loading={isPending}
            onClick={handleSubmit}
            disabled={!selectedPaymentMethod || !isAmountValid}
          >
            {isEdit ? "Save changes" : "Add Expense"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="exp-category">
              Category <span className="text-ink-faint">(optional)</span>
            </Label>
            <Select
              id="exp-category"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setSubcategoryId("");
              }}
              options={[
                { value: "", label: "No category" },
                ...(categories ?? []).map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="exp-payment-method">Payment Method</Label>
            <Select
              id="exp-payment-method"
              value={selectedPaymentMethod?.id ?? ""}
              onChange={(e) => setPaymentMethodId(e.target.value)}
              placeholder="Select method"
              options={(paymentMethods ?? []).map((m) => ({ value: m.id, label: m.name }))}
            />
          </div>
        </div>

        {subcategories.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="exp-subcategory">
              Subcategory <span className="text-ink-faint">(optional)</span>
            </Label>
            <Select
              id="exp-subcategory"
              value={subcategoryId}
              onChange={(e) => setSubcategoryId(e.target.value)}
              options={[
                { value: "", label: "No subcategory" },
                ...subcategories.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="exp-amount">Amount</Label>
          <Input
            id="exp-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            error={amountError ?? undefined}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="exp-payee">
            Paid to <span className="text-ink-faint">(optional)</span>
          </Label>
          <Input
            id="exp-payee"
            type="text"
            autoComplete="off"
            placeholder="Vendor or person paid"
            maxLength={PAYEE_MAX_LENGTH}
            value={payeeName}
            onChange={(e) => setPayeeName(sanitizeFreeText(e.target.value, PAYEE_MAX_LENGTH))}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="exp-remarks">
            Remarks <span className="text-ink-faint">(optional)</span>
          </Label>
          <textarea
            id="exp-remarks"
            value={remarks}
            onChange={(e) => setRemarks(sanitizeFreeText(e.target.value, REMARKS_MAX_LENGTH))}
            maxLength={REMARKS_MAX_LENGTH}
            rows={3}
            placeholder="Add a note about this expense"
            className="w-full resize-none rounded-[var(--radius-sm)] border border-border bg-input p-3 text-[15px] text-ink placeholder:text-ink-faint outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20"
          />
          <p className="text-right text-xs text-ink-faint">
            {remarks.length}/{REMARKS_MAX_LENGTH}
          </p>
        </div>
      </div>
    </Drawer>
  );
}
