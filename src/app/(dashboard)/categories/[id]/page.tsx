"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  useCategoryDetail,
  useCreateSubcategory,
  useDeactivateCategory,
  useDeactivateSubcategory,
  useDeleteCategory,
  useDeleteSubcategory,
  useReactivateCategory,
  useReactivateSubcategory,
  useRenameCategory,
  useRenameSubcategory,
} from "@/hooks/use-categories";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { MAX_NAME_LENGTH, MIN_NAME_LENGTH } from "@/lib/categories/constants";
import type { SubcategoryWithUsage } from "@/types";

const IN_USE_HINT = "In use by transactions or items. Deactivate it instead.";

const isValidName = (value: string): boolean =>
  value.length >= MIN_NAME_LENGTH && value.length <= MAX_NAME_LENGTH;

const describeUsage = (sub: SubcategoryWithUsage): string =>
  sub.removable
    ? "Not used yet"
    : `Used by ${sub.transactionCount} transaction(s), ${sub.itemCount} item(s)`;

export default function EditCategoryPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { data: category, isLoading, isError, refetch } = useCategoryDetail(id);
  const renameCategory = useRenameCategory();
  const deactivateCategory = useDeactivateCategory();
  const reactivateCategory = useReactivateCategory();
  const deleteCategory = useDeleteCategory();
  const createSubcategory = useCreateSubcategory();
  const deactivateSubcategory = useDeactivateSubcategory();
  const reactivateSubcategory = useReactivateSubcategory();
  const deleteSubcategory = useDeleteSubcategory();
  const renameSubcategory = useRenameSubcategory();
  const { ask, dialog } = useConfirmAction();

  // `null` means "not edited": the field shows the saved name without copying it into state.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [subDraft, setSubDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const [subError, setSubError] = useState("");
  // The subcategory being renamed inline, with its draft name.
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [renameError, setRenameError] = useState("");

  if (isLoading) {
    return <Skeleton className="h-64 w-full max-w-[720px]" />;
  }

  if (isError || !category) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-body text-ink-muted">Could not load this category.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => router.push("/categories")}>
            Back to Categories
          </Button>
          <Button variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const isActive = category.status === "active";
  const allowed = category.allowedActions ?? [];
  const canEdit = allowed.includes("edit");
  const canToggle =
    allowed.includes("deactivate") || allowed.includes("reactivate");
  const canDelete = allowed.includes("delete");
  const name = nameDraft ?? category.name;

  const handleRename = () => {
    const trimmed = name.trim();
    if (!isValidName(trimmed)) {
      setNameError(
        `Name must be ${MIN_NAME_LENGTH}-${MAX_NAME_LENGTH} characters`,
      );
      return;
    }
    if (trimmed === category.name) {
      setNameDraft(null);
      return;
    }
    ask({
      title: `Rename to "${trimmed}"?`,
      description: `The category "${category.name}" will be renamed.`,
      tone: "brand",
      run: (done) =>
        renameCategory.mutate(
          { id, name: trimmed },
          {
            onSuccess: () => setNameDraft(null),
            onSettled: done,
          },
        ),
    });
  };

  const handleAddSubcategory = () => {
    const trimmed = subDraft.trim();
    if (!isValidName(trimmed)) {
      setSubError(
        `Subcategory must be ${MIN_NAME_LENGTH}-${MAX_NAME_LENGTH} characters`,
      );
      return;
    }
    ask({
      title: `Add subcategory "${trimmed}"?`,
      description: `It will be added under "${category.name}".`,
      tone: "brand",
      run: (done) =>
        createSubcategory.mutate(
          { categoryId: id, name: trimmed },
          {
            onSuccess: () => setSubDraft(""),
            onSettled: done,
          },
        ),
    });
  };

  const handleToggleCategory = () => {
    if (isActive) {
      ask({
        title: `Deactivate "${category.name}"?`,
        description:
          "It will no longer be offered when recording transactions. History is kept.",
        run: (done) => deactivateCategory.mutate(id, { onSettled: done }),
      });
      return;
    }
    ask({
      title: `Activate "${category.name}"?`,
      description: "It will be offered again when recording transactions.",
      tone: "brand",
      run: (done) => reactivateCategory.mutate(id, { onSettled: done }),
    });
  };

  const handleDeleteCategory = () =>
    ask({
      title: `Delete "${category.name}"?`,
      description:
        "This removes the category and all its subcategories for good.",
      run: (done) =>
        deleteCategory.mutate(id, {
          onSuccess: () => router.push("/categories"),
          onSettled: done,
        }),
    });

  const handleToggleSubcategory = (sub: SubcategoryWithUsage) => {
    if (sub.status === "active") {
      ask({
        title: `Deactivate "${sub.name}"?`,
        description:
          "It will no longer be offered when recording transactions. History is kept.",
        run: (done) =>
          deactivateSubcategory.mutate(sub.id, { onSettled: done }),
      });
      return;
    }
    ask({
      title: `Activate "${sub.name}"?`,
      description: "It will be offered again under this category.",
      tone: "brand",
      run: (done) => reactivateSubcategory.mutate(sub.id, { onSettled: done }),
    });
  };

  const handleStartRename = (sub: SubcategoryWithUsage) => {
    setRenaming({ id: sub.id, name: sub.name });
    setRenameError("");
  };

  const handleCancelRename = () => {
    setRenaming(null);
    setRenameError("");
  };

  const handleRenameSubcategory = (sub: SubcategoryWithUsage) => {
    const trimmed = renaming?.name.trim() ?? "";
    if (!isValidName(trimmed)) {
      setRenameError(
        `Subcategory must be ${MIN_NAME_LENGTH}-${MAX_NAME_LENGTH} characters`,
      );
      return;
    }
    if (trimmed === sub.name) {
      handleCancelRename();
      return;
    }
    ask({
      title: `Rename "${sub.name}" to "${trimmed}"?`,
      tone: "brand",
      run: (done) =>
        renameSubcategory.mutate(
          { id: sub.id, name: trimmed },
          { onSuccess: handleCancelRename, onSettled: done },
        ),
    });
  };

  const handleDeleteSubcategory = (sub: SubcategoryWithUsage) =>
    ask({
      title: `Delete "${sub.name}"?`,
      description: "This removes the subcategory for good.",
      run: (done) => deleteSubcategory.mutate(sub.id, { onSettled: done }),
    });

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
        <h1 className="text-h1 text-ink">Edit Category</h1>
        <Badge tone={isActive ? "success" : "neutral"}>
          {isActive ? "Active" : "Inactive"}
        </Badge>
      </div>

      <div className="flex w-full max-w-[720px] flex-col gap-6 rounded-[var(--radius-lg)] border border-border bg-card p-6">
        <div className="flex flex-col gap-2">
          <Label htmlFor="category-name">Category name</Label>
          <div className="flex items-start gap-2">
            <Input
              id="category-name"
              value={name}
              disabled={!canEdit}
              onChange={(e) => {
                setNameDraft(e.target.value);
                setNameError("");
              }}
              error={nameError}
            />
            {canEdit ? (
              <Button onClick={handleRename} loading={renameCategory.isPending}>
                Save
              </Button>
            ) : null}
          </div>
        </div>

        <div className="h-px w-full bg-border" />

        <div className="flex flex-col gap-3">
          <Label htmlFor="subcategory-name">Subcategories</Label>
          {canEdit ? (
            <div className="flex items-start gap-2">
              <Input
                id="subcategory-name"
                placeholder="e.g. Colour print"
                value={subDraft}
                disabled={!isActive}
                onChange={(e) => {
                  setSubDraft(e.target.value);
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
              <Button
                variant="outline"
                leftIcon={<Plus className="size-4" />}
                disabled={!isActive}
                onClick={handleAddSubcategory}
              >
                Add
              </Button>
            </div>
          ) : null}
          {canEdit && !isActive && (
            <p className="text-caption text-ink-muted">
              Activate the category to add or activate subcategories.
            </p>
          )}

          {category.subcategories.length === 0 ? (
            <p className="text-body text-ink-muted">No subcategories yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-[var(--radius-sm)] border border-border">
              {category.subcategories.map((sub) => (
                <li
                  key={sub.id}
                  className="flex items-center justify-between gap-4 px-4 py-3"
                >
                  {renaming?.id === sub.id ? (
                    <div className="flex flex-1 items-start gap-2">
                      <Input
                        aria-label={`New name for ${sub.name}`}
                        value={renaming.name}
                        autoFocus
                        onChange={(e) => {
                          setRenaming({ id: sub.id, name: e.target.value });
                          setRenameError("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleRenameSubcategory(sub);
                          }
                          if (e.key === "Escape") handleCancelRename();
                        }}
                        error={renameError}
                      />
                      <Button
                        size="icon"
                        aria-label="Save name"
                        loading={renameSubcategory.isPending}
                        onClick={() => handleRenameSubcategory(sub)}
                      >
                        <Check className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label="Cancel rename"
                        onClick={handleCancelRename}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-semibold text-ink">
                            {sub.name}
                          </span>
                          <Badge
                            tone={
                              sub.status === "active" ? "success" : "neutral"
                            }
                          >
                            {sub.status === "active" ? "Active" : "Inactive"}
                          </Badge>
                        </div>
                        <span className="text-caption text-ink-muted">
                          {describeUsage(sub)}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {canEdit ? (
                          <button
                            aria-label={`Rename ${sub.name}`}
                            onClick={() => handleStartRename(sub)}
                            className="rounded-[var(--radius-sm)] text-ink-faint transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                          >
                            <Pencil className="size-4" />
                          </button>
                        ) : null}
                        {canToggle ? (
                          <button
                            aria-label={`${sub.status === "active" ? "Deactivate" : "Activate"} ${sub.name}`}
                            onClick={() => handleToggleSubcategory(sub)}
                            className="rounded-[var(--radius-sm)] text-ink-faint transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                          >
                            {sub.status === "active" ? (
                              <PowerOff className="size-4" />
                            ) : (
                              <Power className="size-4" />
                            )}
                          </button>
                        ) : null}
                        {canDelete ? (
                          <button
                            aria-label={`Delete ${sub.name}`}
                            title={sub.removable ? undefined : IN_USE_HINT}
                            disabled={!sub.removable}
                            onClick={() => handleDeleteSubcategory(sub)}
                            className="rounded-[var(--radius-sm)] text-ink-faint transition-colors hover:text-danger disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-ink-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        ) : null}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="h-px w-full bg-border" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {canToggle ? (
              <Button
                variant="outline"
                leftIcon={
                  isActive ? (
                    <PowerOff className="size-4" />
                  ) : (
                    <Power className="size-4" />
                  )
                }
                onClick={handleToggleCategory}
              >
                {isActive ? "Deactivate" : "Activate"}
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                variant="danger"
                leftIcon={<Trash2 className="size-4" />}
                disabled={!category.usage.removable}
                title={category.usage.removable ? undefined : IN_USE_HINT}
                onClick={handleDeleteCategory}
              >
                Delete
              </Button>
            ) : null}
          </div>
          <Button variant="ghost" onClick={() => router.push("/categories")}>
            Back
          </Button>
        </div>
      </div>

      {dialog}
    </div>
  );
}
