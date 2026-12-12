"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ItemForm } from "@/components/features/products/ItemForm";
import { useCreateItem } from "@/hooks/use-items";

export default function NewProductPage() {
  const router = useRouter();
  // Next preserves hidden pages (cacheComponents); a new visit must start with an empty form.
  const { bfcacheId } = router;
  const createItem = useCreateItem();
  const goBack = () => router.push("/products");

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-4">
        <button
          onClick={goBack}
          aria-label="Back to products"
          className="flex items-center justify-center rounded-[var(--radius-full)] border border-border bg-card p-2 text-ink-muted transition-colors hover:bg-surface-100 hover:text-ink"
        >
          <ArrowLeft className="size-4" />
        </button>
        <h1 className="text-h1 text-ink">New Product</h1>
      </div>

      <div className="w-full max-w-[640px] rounded-[var(--radius-lg)] border border-border bg-card p-6">
        <ItemForm
          key={bfcacheId}
          submitLabel="Create Product"
          isSubmitting={createItem.isPending}
          onCancel={goBack}
          onSubmit={(input) => createItem.mutate(input, { onSuccess: goBack })}
        />
      </div>
    </div>
  );
}
