"use client";

import { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { Printer, Tag, X } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/phone-input";
import { isValidPhone } from "@/lib/phone";
import { Select } from "@/components/ui/Select";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Checkbox } from "@/components/ui/Checkbox";
import { DatePicker, toDay } from "@/components/ui/DatePicker";
import { TimePicker, toTimeString } from "@/components/ui/TimePicker";
import { Label } from "@/components/ui/Label";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { computeDiscount, type DiscountMode } from "@/lib/discount";
import { currencySymbol, decimalInputError } from "@/lib/decimal-input";
import { useAuthStore } from "@/stores/auth-store";
import { REMARKS_MAX_LENGTH, sanitizeFreeText } from "@/lib/text-input";
import { formatCurrencyExact } from "@/lib/utils";
import { useCategories } from "@/hooks/use-categories";
import { useCreateCustomer, useCustomers } from "@/hooks/use-customers";
import { useItemOptions } from "@/hooks/use-items";
import { useCreateTransaction } from "@/hooks/use-transactions";
import { usePaymentMethods } from "@/hooks/use-payment-methods";
import { CustomerModeToggle, type CustomerMode } from "./CustomerModeToggle";
import type { ItemOption } from "@/services/items-service";
import type { Customer } from "@/types";

const MIN_CUSTOMER_NAME_LENGTH = 2;

export function AddTransactionModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  // Fetched only once the drawer is opened, not when the page that hosts it loads.
  const { data: categories } = useCategories("active", { enabled: open });
  const { data: paymentMethods } = usePaymentMethods({ enabled: open });
  const { data: customersPage } = useCustomers(
    { limit: 100 },
    { enabled: open },
  );

  const { data: itemOptions, isError: isItemsError } = useItemOptions({
    enabled: open,
  });

  const [isProductMode, setIsProductMode] = useState(false);
  const [itemId, setItemId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [customerMode, setCustomerMode] = useState<CustomerMode>("existing");
  const [newCustomer, setNewCustomer] = useState({
    name: "",
    phone: "",
    email: "",
  });
  const [customerError, setCustomerError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  // Kept as the text being typed so the field never shows a stray leading zero ("066").
  const [quantityText, setQuantityText] = useState("1");
  const [unitPriceText, setUnitPriceText] = useState("");
  // Currency comes from the signed-in business (`/auth/me`), INR until it loads.
  const currency = useAuthStore((state) => state.me?.business?.currency) ?? "INR";
  const symbol = currencySymbol(currency);
  const quantityError = decimalInputError(quantityText, { maxDecimals: 0, allowZero: false });
  const unitPriceError = decimalInputError(unitPriceText, { maxDecimals: 2, allowZero: true });
  const quantity = quantityError ? 0 : Number(quantityText) || 0;
  // Money stays a decimal string; only the whole-number quantity is a JS number.
  const unitPrice = unitPriceError || unitPriceText.trim() === "" ? "0" : unitPriceText.trim();
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [hasDiscount, setHasDiscount] = useState(false);
  const [discountMode, setDiscountMode] = useState<DiscountMode>("amount");
  const [discountValue, setDiscountValue] = useState("");
  const [date, setDate] = useState(() => toDay(new Date()));
  const [time, setTime] = useState(() => toTimeString(new Date()));
  const [remarks, setRemarks] = useState("");
  const [printBill, setPrintBill] = useState(false);

  // The category that will be submitted: the chosen one, else the first (shown as selected).
  const selectedCategory =
    categories?.find((c) => c.id === categoryId) ?? categories?.[0];
  const subcategories = useMemo(
    () =>
      selectedCategory?.subcategories.filter((s) => s.status === "active") ??
      [],
    [selectedCategory],
  );

  // The method that will be submitted: the chosen one, else the first (shown as selected).
  const selectedPaymentMethod =
    paymentMethods?.find((m) => m.id === paymentMethodId) ??
    paymentMethods?.[0];

  const items = useMemo(() => itemOptions ?? [], [itemOptions]);
  const selectedItem = items.find((i) => i.id === itemId) ?? null;

  /** Picking an item fills its default price (still editable); category and subcategory follow it. */
  const handleItemChange = (item: ItemOption | null) => {
    setItemId(item?.id ?? "");
    if (item) setUnitPriceText(new Decimal(item.defaultPrice).toFixed());
  };

  /** Switching modes starts the classification over, so a stale item or category never lingers. */
  const handleProductModeToggle = () => {
    setIsProductMode((current) => !current);
    setItemId("");
    setCategoryId("");
    setSubcategoryId("");
  };

  // In product mode the item decides the classification; otherwise the form's own selects do.
  const category = isProductMode
    ? selectedItem?.category ?? null
    : selectedCategory ?? null;
  const subcategory = isProductMode ? selectedItem?.subcategory ?? null : null;

  const customers = useMemo(() => customersPage?.items ?? [], [customersPage]);
  const selectedCustomer = customers.find((c) => c.id === customerId) ?? null;

  const handleCustomerChange = (customer: Customer | null) => {
    setCustomerId(customer?.id ?? "");
  };

  const totals = useMemo(
    () =>
      computeDiscount({
        quantity,
        unitPrice,
        mode: discountMode,
        value: hasDiscount ? discountValue : "",
      }),
    [quantity, unitPrice, discountMode, discountValue, hasDiscount],
  );
  const hasDiscountApplied = hasDiscount && totals.discount !== "0.00";
  const isAmountValid = quantity > 0 && !quantityError && !unitPriceError && totals.error === null;

  const handleToggleDiscount = () => {
    setHasDiscount((current) => !current);
    setDiscountValue("");
  };

  const handleDiscountModeChange = (mode: DiscountMode) => {
    setDiscountMode(mode);
    setDiscountValue("");
  };

  const createTransaction = useCreateTransaction();
  const createCustomer = useCreateCustomer();

  const reset = () => {
    setIsProductMode(false);
    setItemId("");
    setCategoryId("");
    setSubcategoryId("");
    setCustomerId("");
    setCustomerMode("existing");
    setNewCustomer({ name: "", phone: "", email: "" });
    setCustomerError("");
    setPhoneError("");
    setQuantityText("1");
    setUnitPriceText("");
    setPaymentMethodId("");
    setHasDiscount(false);
    setDiscountMode("amount");
    setDiscountValue("");
    setRemarks("");
    setPrintBill(false);
    setDate(toDay(new Date()));
    setTime(toTimeString(new Date()));
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleCustomerModeChange = (mode: CustomerMode) => {
    setCustomerMode(mode);
    setCustomerError("");
  };

  const handleNewCustomerChange = (
    field: "name" | "phone" | "email",
    value: string,
  ) => {
    setNewCustomer((current) => ({ ...current, [field]: value }));
    setCustomerError("");
    setPhoneError("");
  };

  /** Creates the typed customer through the customers API and returns it, or null on failure. */
  const saveNewCustomer = async (): Promise<Customer | null> => {
    const name = newCustomer.name.trim();
    if (name.length < MIN_CUSTOMER_NAME_LENGTH) {
      setCustomerError("Enter the customer's name");
      return null;
    }
    const phone = newCustomer.phone.trim();
    if (phone && !isValidPhone(phone)) {
      setPhoneError("Enter a valid phone number");
      return null;
    }
    try {
      return await createCustomer.mutateAsync({
        name,
        phone: newCustomer.phone.trim(),
        email: newCustomer.email.trim() || undefined,
      });
    } catch {
      // The mutation hook already shows the server's message in a toast.
      return null;
    }
  };

  const handleSubmit = async () => {
    if (!category || !selectedPaymentMethod || !isAmountValid) return;

    // A new customer is saved first (customers API); an empty name means a walk-in sale.
    let customer: Customer | null = null;
    if (customerMode === "existing") {
      customer = selectedCustomer;
    } else if (newCustomer.name.trim() !== "") {
      customer = await saveNewCustomer();
      if (!customer) return;
      // Keep the saved customer selected, so retrying a failed transaction adds no duplicate.
      setCustomerId(customer.id);
      setCustomerMode("existing");
    }

    createTransaction.mutate(
      {
        type: "income",
        categoryId: category.id,
        subcategoryId: (isProductMode ? subcategory?.id : subcategoryId) || undefined,
        itemId: (isProductMode ? itemId : "") || undefined,
        customerId: customer?.id,
        paymentMethodId: selectedPaymentMethod.id,
        date,
        time,
        quantity,
        unitPrice: new Decimal(unitPrice).toFixed(2),
        discountAmount: totals.discount,
        amount: totals.total,
        remarks: remarks.trim() || undefined,
        printBill,
      },
      { onSuccess: handleClose },
    );
  };

  return (
    <Drawer
      open={open}
      onClose={handleClose}
      title="Add Transaction"
      width={560}
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            loading={createTransaction.isPending || createCustomer.isPending}
            onClick={handleSubmit}
            disabled={
              !category || !selectedPaymentMethod || !isAmountValid
            }
          >
            Create Transaction
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {/* Hidden only when the list could not be loaded (e.g. no item permission). */}
        {!isItemsError && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="txn-item">Product / service</Label>
              <button
                type="button"
                aria-pressed={isProductMode}
                onClick={handleProductModeToggle}
                className="rounded-[var(--radius-full)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              >
                <Badge
                  tone={isProductMode ? "brand" : "neutral"}
                  className="cursor-pointer"
                >
                  Pick a product
                </Badge>
              </button>
            </div>
            {isProductMode && (
              <Combobox
                items={items}
                value={selectedItem}
                onValueChange={handleItemChange}
                itemToStringLabel={(item: ItemOption) => item.name}
                isItemEqualToValue={(a: ItemOption, b: ItemOption) =>
                  a.id === b.id
                }
              >
                <ComboboxInput
                  id="txn-item"
                  placeholder="Search or select product"
                  showClear
                />
                <ComboboxContent>
                  <ComboboxEmpty>No products found.</ComboboxEmpty>
                  <ComboboxList>
                    {(item: ItemOption) => (
                      <ComboboxItem key={item.id} value={item}>
                        {item.name}
                        <span className="ml-auto pl-3 text-ink-muted">
                          {formatCurrencyExact(item.defaultPrice, currency)}
                        </span>
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="txn-category">Category</Label>
            <Select
              id="txn-category"
              disabled={isProductMode}
              value={category?.id ?? ""}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setSubcategoryId("");
              }}
              placeholder="Select category"
              options={
                isProductMode
                  ? category
                    ? [{ value: category.id, label: category.name }]
                    : []
                  : (categories ?? []).map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="txn-payment-method">Payment Method</Label>
            <Select
              id="txn-payment-method"
              value={selectedPaymentMethod?.id ?? ""}
              onChange={(e) => setPaymentMethodId(e.target.value)}
              placeholder="Select method"
              options={(paymentMethods ?? []).map((m) => ({
                value: m.id,
                label: m.name,
              }))}
            />
          </div>
        </div>

        {(isProductMode ? subcategory !== null : subcategories.length > 0) && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="txn-subcategory">
              Subcategory{" "}
              {!isProductMode && (
                <span className="text-ink-faint">(optional)</span>
              )}
            </Label>
            <Select
              id="txn-subcategory"
              disabled={isProductMode}
              value={isProductMode ? (subcategory?.id ?? "") : subcategoryId}
              onChange={(e) => setSubcategoryId(e.target.value)}
              options={
                isProductMode && subcategory
                  ? [{ value: subcategory.id, label: subcategory.name }]
                  : [
                      { value: "", label: "No subcategory" },
                      ...subcategories.map((s) => ({
                        value: s.id,
                        label: s.name,
                      })),
                    ]
              }
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <Label
              htmlFor={
                customerMode === "existing"
                  ? "txn-customer"
                  : "txn-new-customer-name"
              }
            >
              Customer
            </Label>
            <CustomerModeToggle
              value={customerMode}
              onChange={handleCustomerModeChange}
            />
          </div>

          {customerMode === "existing" ? (
            <Combobox
              items={customers}
              value={selectedCustomer}
              onValueChange={handleCustomerChange}
              itemToStringLabel={(customer: Customer) => customer.name}
              isItemEqualToValue={(a: Customer, b: Customer) => a.id === b.id}
            >
              <ComboboxInput
                id="txn-customer"
                placeholder="Search or select customer"
                showClear
              />
              <ComboboxContent>
                <ComboboxEmpty>No customers found.</ComboboxEmpty>
                <ComboboxList>
                  {(customer: Customer) => (
                    <ComboboxItem key={customer.id} value={customer}>
                      {customer.name}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          ) : (
            <div className="flex flex-col gap-3">
              <Input
                id="txn-new-customer-name"
                placeholder="Customer name"
                value={newCustomer.name}
                onChange={(e) =>
                  handleNewCustomerChange("name", e.target.value)
                }
                error={customerError}
              />
              <div className="grid grid-cols-1 gap-3">
                <PhoneInput
                  aria-label="Customer phone"
                  placeholder="Phone (optional)"
                  value={newCustomer.phone}
                  onChange={(value) => handleNewCustomerChange("phone", value)}
                  error={phoneError}
                />
                <Input
                  aria-label="Customer email"
                  type="email"
                  placeholder="Email (optional)"
                  value={newCustomer.email}
                  onChange={(e) =>
                    handleNewCustomerChange("email", e.target.value)
                  }
                />
              </div>
              <p className="text-caption text-ink-muted">
                The customer is added to your customer list when you create the
                transaction.
              </p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="txn-quantity">Quantity</Label>
            <Input
              id="txn-quantity"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={quantityText}
              onChange={(e) => setQuantityText(e.target.value)}
              error={quantityError ?? undefined}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="txn-unit-price">Unit Price</Label>
            <Input
              id="txn-unit-price"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={unitPriceText}
              onChange={(e) => setUnitPriceText(e.target.value)}
              error={unitPriceError ?? undefined}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {hasDiscount ? (
            <div className="flex flex-col gap-3 rounded-[var(--radius-sm)] border border-border p-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="txn-discount">Discount</Label>
                <button
                  type="button"
                  onClick={handleToggleDiscount}
                  className="inline-flex items-center gap-1 text-caption text-ink-muted hover:text-ink"
                >
                  <X className="size-3.5" aria-hidden /> Remove
                </button>
              </div>
              <SegmentedControl
                fullWidth
                value={discountMode}
                onChange={handleDiscountModeChange}
                options={[
                  { value: "amount", label: `Discount amount (${symbol})` },
                  { value: "finalPrice", label: `Final price (${symbol})` },
                ]}
              />
              <Input
                id="txn-discount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder={
                  discountMode === "amount"
                    ? "Amount to take off"
                    : "Price after discount"
                }
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                error={totals.error ?? undefined}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={handleToggleDiscount}
              className="inline-flex w-fit items-center gap-1.5 text-body-sm font-medium text-brand hover:underline"
            >
              <Tag className="size-3.5" aria-hidden /> Add discount
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border-2 border-brand/40 bg-brand-subtle px-5 py-4 shadow-sm">
          {hasDiscountApplied && (
            <>
              <div className="flex items-center justify-between text-body-sm text-ink-muted">
                <span>Subtotal</span>
                <span className="tabular">
                  {formatCurrencyExact(totals.subtotal, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between text-body-sm text-ink-muted">
                <span>Discount</span>
                <span className="tabular">
                  − {formatCurrencyExact(totals.discount, currency)}
                </span>
              </div>
            </>
          )}
          <div className="flex items-center justify-between gap-4">
            <p className="text-body font-semibold text-brand">
              {hasDiscountApplied
                ? "Total after discount"
                : "Total (auto-calculated)"}
            </p>
            <p className="tabular text-h1 text-brand">
              {formatCurrencyExact(totals.total, currency)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="txn-date">Date</Label>
            <DatePicker id="txn-date" value={date} onChange={setDate} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="txn-time">Time</Label>
            <TimePicker id="txn-time" value={time} onChange={setTime} />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="txn-remarks">
            Remarks <span className="text-ink-faint">(optional)</span>
          </Label>
          <textarea
            id="txn-remarks"
            value={remarks}
            onChange={(e) => setRemarks(sanitizeFreeText(e.target.value, REMARKS_MAX_LENGTH))}
            maxLength={REMARKS_MAX_LENGTH}
            rows={3}
            placeholder="Add a note about this transaction"
            className="w-full resize-none rounded-[var(--radius-sm)] border border-border bg-input p-3 text-[15px] text-ink placeholder:text-ink-faint outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20"
          />
          <p className="text-right text-xs text-ink-faint">
            {remarks.length}/{REMARKS_MAX_LENGTH}
          </p>
        </div>

        <Checkbox
          label={
            <span className="inline-flex items-center gap-1.5">
              <Printer className="size-3.5" /> Print Bill
            </span>
          }
          checked={printBill}
          onChange={(e) => setPrintBill(e.target.checked)}
        />
      </div>
    </Drawer>
  );
}
