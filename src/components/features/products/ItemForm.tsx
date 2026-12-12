"use client";

import { useState } from "react";
import Decimal from "decimal.js";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useCategories } from "@/hooks/use-categories";
import { decimalInputError } from "@/lib/decimal-input";
import { MAX_ITEM_NAME_LENGTH, MIN_ITEM_NAME_LENGTH } from "@/lib/items/constants";
import {
  isValidPrice,
  type Item,
  type ItemInput,
  type ItemType,
} from "@/services/items-service";

const TYPE_OPTIONS: { value: ItemType; label: string }[] = [
  { value: "product", label: "Product" },
  { value: "service", label: "Service" },
];

/** No leading space, and never more than two spaces in a row. */
const sanitizeName = (value: string): string =>
  value.replace(/^\s+/, "").replace(/\s{3,}/g, "  ").slice(0, MAX_ITEM_NAME_LENGTH);

interface FormErrors {
  name?: string;
  categoryId?: string;
  defaultPrice?: string;
}

export interface ItemFormProps {
  /** The item being edited; omit to create one. */
  item?: Item;
  submitLabel: string;
  isSubmitting: boolean;
  onSubmit: (input: ItemInput) => void;
  onCancel: () => void;
}

/** Shared by "New product" and "Edit product". */
export function ItemForm({ item, submitLabel, isSubmitting, onSubmit, onCancel }: ItemFormProps) {
  const { data: categories } = useCategories("active");

  const [name, setName] = useState(item?.name ?? "");
  const [itemType, setItemType] = useState<ItemType>(item?.itemType ?? "service");
  const [categoryId, setCategoryId] = useState(item?.category?.id ?? "");
  const [subcategoryId, setSubcategoryId] = useState(item?.subcategory?.id ?? "");
  const [defaultPrice, setDefaultPrice] = useState(item?.defaultPrice ?? "");
  const [errors, setErrors] = useState<FormErrors>({});

  // The item's current category may have been deactivated since; keep it selectable.
  const categoryOptions = [...(categories ?? [])].map((c) => ({ value: c.id, label: c.name }));
  if (item?.category && !categoryOptions.some((o) => o.value === item.category?.id)) {
    categoryOptions.push({ value: item.category.id, label: item.category.name });
  }

  const selectedCategory = categories?.find((c) => c.id === categoryId);
  const subcategoryOptions = [
    { value: "", label: "No subcategory" },
    ...(selectedCategory?.subcategories ?? [])
      .filter((s) => s.status === "active")
      .map((s) => ({ value: s.id, label: s.name })),
  ];
  // An unchanged subcategory of an unchanged category stays listed even if it is inactive now.
  if (
    item?.subcategory &&
    categoryId === item.category?.id &&
    !subcategoryOptions.some((o) => o.value === item.subcategory?.id)
  ) {
    subcategoryOptions.push({ value: item.subcategory.id, label: item.subcategory.name });
  }

  const priceError = decimalInputError(defaultPrice, { maxDecimals: 2, allowZero: true });

  const handleSubmit = () => {
    const trimmed = name.trim();
    const nextErrors: FormErrors = {};
    if (trimmed.length < MIN_ITEM_NAME_LENGTH || trimmed.length > MAX_ITEM_NAME_LENGTH) {
      nextErrors.name = `Name must be ${MIN_ITEM_NAME_LENGTH}-${MAX_ITEM_NAME_LENGTH} characters`;
    }
    if (!categoryId) nextErrors.categoryId = "Select a category";
    if (priceError || !isValidPrice(defaultPrice)) {
      nextErrors.defaultPrice = priceError ?? "Enter a price like 50 or 49.50";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      name: trimmed,
      itemType,
      categoryId,
      subcategoryId: subcategoryId || null,
      defaultPrice: new Decimal(defaultPrice.trim()).toFixed(2),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Label htmlFor="item-name">Name</Label>
        <Input
          id="item-name"
          placeholder="e.g. Spiral Binding"
          value={name}
          maxLength={MAX_ITEM_NAME_LENGTH}
          autoComplete="off"
          onChange={(e) => {
            setName(sanitizeName(e.target.value));
            setErrors((current) => ({ ...current, name: undefined }));
          }}
          error={errors.name}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label>Type</Label>
        <SegmentedControl options={TYPE_OPTIONS} value={itemType} onChange={setItemType} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-category">Category</Label>
          <Select
            id="item-category"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setSubcategoryId("");
              setErrors((current) => ({ ...current, categoryId: undefined }));
            }}
            placeholder="Select category"
            options={categoryOptions}
            error={errors.categoryId}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="item-subcategory">
            Subcategory <span className="text-ink-faint">(optional)</span>
          </Label>
          <Select
            id="item-subcategory"
            value={subcategoryId}
            disabled={!categoryId}
            onChange={(e) => setSubcategoryId(e.target.value)}
            options={subcategoryOptions}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:max-w-[280px]">
        <Label htmlFor="item-price">Price (₹)</Label>
        <Input
          id="item-price"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={defaultPrice}
          onChange={(e) => {
            setDefaultPrice(e.target.value);
            setErrors((current) => ({ ...current, defaultPrice: undefined }));
          }}
          error={priceError ?? errors.defaultPrice}
        />
        <p className="text-caption text-ink-muted">
          Pre-filled as the unit price when this product is picked on a transaction.
        </p>
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-border pt-5">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button loading={isSubmitting} onClick={handleSubmit}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
