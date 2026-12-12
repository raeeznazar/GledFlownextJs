"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
} from "@/components/ui/Table";
import { SkeletonRow } from "@/components/ui/Skeleton";
import {
  useCategories,
  useDeactivateCategory,
  useDeleteCategory,
  useReactivateCategory,
} from "@/hooks/use-categories";
import { useCan } from "@/hooks/use-can";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { formatDate } from "@/lib/utils";
import type { Category } from "@/types";

const ACTION_BUTTON_CLASS =
  "rounded-[var(--radius-sm)] text-ink-faint transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

export default function CategoriesPage() {
  const router = useRouter();
  const can = useCan();
  const { data: categories, isLoading } = useCategories("all");
  const deleteCategory = useDeleteCategory();
  const deactivateCategory = useDeactivateCategory();
  const reactivateCategory = useReactivateCategory();
  const { ask, dialog } = useConfirmAction();

  // The Actions column only exists when at least one row has a list action to show.
  const showActions = Boolean(
    categories?.some((c) => c.allowedActions?.some((a) => a !== "edit")),
  );
  const columnCount = showActions ? 5 : 4;

  const handleDelete = (category: Category) =>
    ask({
      title: `Delete "${category.name}"?`,
      description:
        "This removes the category and its subcategories for good. It only works when no transaction or item uses it; otherwise deactivate it instead.",
      run: (done) => deleteCategory.mutate(category.id, { onSettled: done }),
    });

  const handleToggle = (category: Category) => {
    if (category.status === "active") {
      ask({
        title: `Deactivate "${category.name}"?`,
        description: "It will no longer be offered when recording transactions. History is kept.",
        run: (done) => deactivateCategory.mutate(category.id, { onSettled: done }),
      });
      return;
    }
    ask({
      title: `Activate "${category.name}"?`,
      description: "It will be offered again when recording transactions.",
      tone: "brand",
      run: (done) => reactivateCategory.mutate(category.id, { onSettled: done }),
    });
  };

  return (
    <>
      <PageHeader
        title="Categories"
        description="Organize the products and services staff pick from when recording a transaction."
        action={
          can("category:create") ? (
            <Button
              leftIcon={<Plus className="size-4" />}
              onClick={() => router.push("/categories/new")}
            >
              Category
            </Button>
          ) : undefined
        }
      />

      <div className="bg-card rounded-[var(--radius-md)]">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeadCell>Category</TableHeadCell>
              <TableHeadCell>Subcategories</TableHeadCell>
              <TableHeadCell className="w-[120px]">Status</TableHeadCell>
              <TableHeadCell className="w-[160px]">Created</TableHeadCell>
              {showActions ? (
                <TableHeadCell className="w-[100px] text-right">Actions</TableHeadCell>
              ) : null}
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={columnCount}>
                    <SkeletonRow cols={columnCount} />
                  </td>
                </tr>
              ))
            ) : categories?.length ? (
              categories.map((c) => {
                const activeSubcategories = c.subcategories.filter((s) => s.status === "active");
                return (
                  <TableRow
                    key={c.id}
                    onClick={() => router.push(`/categories/${c.id}`)}
                    className="cursor-pointer"
                  >
                    <TableCell>
                      <Link
                        href={`/categories/${c.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                      >
                        {c.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {activeSubcategories.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {activeSubcategories.map((sub) => (
                            <Badge key={sub.id} tone="neutral">
                              {sub.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-ink-faint">None</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge tone={c.status === "active" ? "success" : "neutral"}>
                        {c.status === "active" ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-ink-muted">{formatDate(c.createdAt)}</TableCell>
                    {showActions ? (
                      <TableCell>
                        <div className="flex items-center justify-end gap-3">
                          {c.allowedActions?.some((a) => a === "deactivate" || a === "reactivate") ? (
                            <button
                              aria-label={`${c.status === "active" ? "Deactivate" : "Activate"} ${c.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggle(c);
                              }}
                              className={`${ACTION_BUTTON_CLASS} hover:text-ink`}
                            >
                              {c.status === "active" ? (
                                <PowerOff className="size-4" />
                              ) : (
                                <Power className="size-4" />
                              )}
                            </button>
                          ) : null}
                          {c.allowedActions?.includes("delete") ? (
                            <button
                              aria-label={`Delete ${c.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(c);
                              }}
                              className={`${ACTION_BUTTON_CLASS} hover:text-danger`}
                            >
                              <Trash2 className="size-4" />
                            </button>
                          ) : null}
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={columnCount} className="py-10 text-center text-ink-muted">
                  No categories yet. Create one to get started.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {dialog}
    </>
  );
}
