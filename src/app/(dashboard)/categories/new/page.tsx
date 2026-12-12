"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { useCreateCategory } from "@/hooks/use-categories";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { MAX_NAME_LENGTH, MIN_NAME_LENGTH } from "@/lib/categories/constants";

const MAX_SUBCATEGORIES = 50;

export default function NewCategoryPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [subcategories, setSubcategories] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [subError, setSubError] = useState("");
  const createCategory = useCreateCategory();
  const { ask, dialog } = useConfirmAction();

  // `cacheComponents` keeps a left page's state alive, so clear the form when the page is left:
  // every visit then starts empty.
  useEffect(
    () => () => {
      setName("");
      setSubcategories([]);
      setDraft("");
      setError("");
      setSubError("");
    },
    [],
  );

  /** Returns the list with the draft added, or null (and sets the error) when it is invalid. */
  const withDraft = (): string[] | null => {
    const value = draft.trim();
    if (!value) return subcategories;
    if (value.length < MIN_NAME_LENGTH || value.length > MAX_NAME_LENGTH) {
      setSubError(`Subcategory must be ${MIN_NAME_LENGTH}-${MAX_NAME_LENGTH} characters`);
      return null;
    }
    if (subcategories.some((existing) => existing.toLowerCase() === value.toLowerCase())) {
      setSubError("This subcategory is already added");
      return null;
    }
    if (subcategories.length >= MAX_SUBCATEGORIES) {
      setSubError(`At most ${MAX_SUBCATEGORIES} subcategories`);
      return null;
    }
    return [...subcategories, value];
  };

  const handleAddSubcategory = () => {
    const next = withDraft();
    if (!next) return;
    setSubcategories(next);
    setDraft("");
    setSubError("");
  };

  const handleRemoveSubcategory = (value: string) => {
    setSubcategories((current) => current.filter((existing) => existing !== value));
  };

  const handleSubmit = () => {
    const trimmed = name.trim();
    if (trimmed.length < MIN_NAME_LENGTH) {
      setError("Category name is required");
      return;
    }
    // A subcategory typed but not yet added still counts.
    const finalList = withDraft();
    if (!finalList) return;
    ask({
      title: `Create category "${trimmed}"?`,
      description: finalList.length
        ? `It will be created with ${finalList.length} subcategor${finalList.length === 1 ? "y" : "ies"}: ${finalList.join(", ")}.`
        : "It will be created without subcategories.",
      tone: "brand",
      run: (done) =>
        createCategory.mutate(
          { name: trimmed, subcategories: finalList },
          { onSuccess: () => router.push("/categories"), onSettled: done }
        ),
    });
  };

  return (
    <div className="flex flex-col gap-10">
      <div className="flex items-center gap-4">
        <button
          onClick={() => router.push("/categories")}
          aria-label="Back to categories"
          className="flex items-center justify-center rounded-[var(--radius-full)] border border-border bg-card p-2 text-ink-muted transition-colors hover:bg-surface-100 hover:text-ink"
        >
          <ArrowLeft className="size-4" />
        </button>
        <h1 className="text-h1 text-ink">New Category</h1>
      </div>

      <div className="flex w-full max-w-[640px] flex-col gap-6 rounded-[var(--radius-lg)] border border-border bg-card p-6">
        <div className="flex flex-col gap-2">
          <Label htmlFor="category-name">Category name</Label>
          <Input
            id="category-name"
            autoComplete="off"
            placeholder="e.g. Stationery"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            error={error}
          />
        </div>

        <div className="h-px w-full bg-border" />

        <div className="flex flex-col gap-3">
          <Label htmlFor="subcategory-name">Subcategories</Label>
          <div className="flex items-start gap-2">
            <div className="flex-1">
              <Input
                id="subcategory-name"
                placeholder="e.g. Colour print"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setSubError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSubcategory();
                  }
                }}
                error={subError}
              />
            </div>
            <Button variant="outline" leftIcon={<Plus className="size-4" />} onClick={handleAddSubcategory}>
              Add
            </Button>
          </div>
          {subcategories.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {subcategories.map((value) => (
                <li key={value}>
                  <Badge tone="neutral" className="gap-1.5">
                    {value}
                    <button
                      type="button"
                      aria-label={`Remove ${value}`}
                      onClick={() => handleRemoveSubcategory(value)}
                      className="text-ink-faint transition-colors hover:text-danger"
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="h-px w-full bg-border" />

        <div className="flex items-center justify-end gap-3">
          <Button variant="outline" onClick={() => router.push("/categories")}>
            Cancel
          </Button>
          <Button loading={createCategory.isPending} onClick={handleSubmit}>
            Create Category
          </Button>
        </div>
      </div>

      {dialog}
    </div>
  );
}
