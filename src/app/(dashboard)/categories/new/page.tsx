"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useCreateCategory } from "@/hooks/use-categories";
import type { TransactionType } from "@/types";

export default function NewCategoryPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [type, setType] = useState<TransactionType>("income");
  const [error, setError] = useState("");
  const createCategory = useCreateCategory();

  const handleSubmit = () => {
    if (!name.trim()) {
      setError("Category name is required");
      return;
    }
    createCategory.mutate(
      { name: name.trim(), type },
      { onSuccess: () => router.push("/categories") }
    );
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

      <div className="flex w-full max-w-[640px] flex-col gap-6 rounded-[var(--radius-md)] border border-border bg-card p-6">
        <div className="flex flex-col gap-2">
          <Label htmlFor="category-name">Category name</Label>
          <Input
            id="category-name"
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
          <Label>Type</Label>
          <SegmentedControl
            fullWidth
            value={type}
            onChange={setType}
            options={[
              { value: "income", label: "Income" },
              { value: "expense", label: "Expense" },
            ]}
          />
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
    </div>
  );
}
