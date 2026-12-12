"use client";

import { useLayoutEffect, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import { ItemForm } from "@/components/features/products/ItemForm";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import {
  useDeactivateItem,
  useDeleteItem,
  useItem,
  useReactivateItem,
  useUpdateItem,
} from "@/hooks/use-items";
import { formatCurrencyExact, formatDateTime } from "@/lib/utils";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className="text-body-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

export default function ProductDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { data: item, isLoading, isError, refetch } = useItem(params.id);
  const updateItem = useUpdateItem();
  const deactivateItem = useDeactivateItem();
  const reactivateItem = useReactivateItem();
  const deleteItem = useDeleteItem();
  const { ask, dialog } = useConfirmAction();
  const [isEditing, setIsEditing] = useState(false);

  // Next keeps hidden pages alive (cacheComponents): drop an unfinished edit when leaving.
  useLayoutEffect(() => () => setIsEditing(false), []);

  const goBack = () => router.push("/products");

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  if (isError || !item) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-body text-ink-muted">Could not load this product.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={goBack}>
            Back to Products
          </Button>
          <Button variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const isActive = item.status === "active";
  const allowed = item.allowedActions ?? [];
  const canToggle = allowed.includes("deactivate") || allowed.includes("reactivate");
  const canEdit = allowed.includes("edit");
  const canDelete = allowed.includes("delete");

  const handleDelete = () =>
    ask({
      title: `Delete "${item.name}"?`,
      description:
        "This removes it for good. It only works when no transaction uses it; otherwise disable it instead.",
      run: (done) =>
        deleteItem.mutate(item.id, { onSuccess: goBack, onSettled: done }),
    });

  const handleToggle = () =>
    ask(
      isActive
        ? {
            title: `Disable "${item.name}"?`,
            description:
              "It will no longer be offered when recording transactions. Past transactions are kept.",
            run: (done) => deactivateItem.mutate(item.id, { onSettled: done }),
          }
        : {
            title: `Enable "${item.name}"?`,
            description: "It will be offered again when recording transactions.",
            tone: "brand",
            run: (done) => reactivateItem.mutate(item.id, { onSettled: done }),
          },
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={goBack}
            aria-label="Back to products"
            className="flex items-center justify-center rounded-[var(--radius-full)] border border-border bg-card p-2 text-ink-muted transition-colors hover:bg-surface-100 hover:text-ink"
          >
            <ArrowLeft className="size-4" />
          </button>
          <h1 className="text-h2 text-ink">{item.name}</h1>
          <Badge tone={isActive ? "success" : "neutral"}>{isActive ? "Active" : "Disabled"}</Badge>
        </div>
        {!isEditing && (
          <div className="flex gap-2">
            {canToggle ? (
              <Button
                variant="outline"
                leftIcon={isActive ? <PowerOff className="size-4" /> : <Power className="size-4" />}
                onClick={handleToggle}
              >
                {isActive ? "Disable" : "Enable"}
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                variant="danger"
                leftIcon={<Trash2 className="size-4" />}
                onClick={handleDelete}
              >
                Delete
              </Button>
            ) : null}
            {/* The API only edits active items, so Edit is offered only while it is active. */}
            {canEdit ? (
              <Button leftIcon={<Pencil className="size-4" />} onClick={() => setIsEditing(true)}>
                Edit
              </Button>
            ) : null}
          </div>
        )}
      </div>

      <Card>
        <CardContent>
          {isEditing ? (
            <div className="max-w-[640px]">
              <ItemForm
                item={item}
                submitLabel="Save Changes"
                isSubmitting={updateItem.isPending}
                onCancel={() => setIsEditing(false)}
                onSubmit={(input) =>
                  updateItem.mutate(
                    { id: item.id, input },
                    { onSuccess: () => setIsEditing(false) },
                  )
                }
              />
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
              <Detail label="Type">
                <span className="capitalize">{item.itemType}</span>
              </Detail>
              <Detail label="Category">{item.category?.name ?? "—"}</Detail>
              <Detail label="Subcategory">{item.subcategory?.name ?? "—"}</Detail>
              <Detail label="Price">{formatCurrencyExact(item.defaultPrice)}</Detail>
              <Detail label="Created">{formatDateTime(item.createdAt)}</Detail>
              <Detail label="Last updated">{formatDateTime(item.updatedAt)}</Detail>
            </dl>
          )}
        </CardContent>
      </Card>

      {dialog}
    </div>
  );
}
