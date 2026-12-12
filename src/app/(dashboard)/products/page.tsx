"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Power, PowerOff, Search, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { SkeletonRow } from "@/components/ui/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
} from "@/components/ui/Table";
import { useCan } from "@/hooks/use-can";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useDeactivateItem, useDeleteItem, useItems, useReactivateItem } from "@/hooks/use-items";
import { formatCurrencyExact } from "@/lib/utils";
import type { Item, ItemStatusFilter, ItemType } from "@/services/items-service";

const PAGE_SIZE = 10;
// The API rejects a search shorter than this; send nothing until it is reached.
const MIN_SEARCH_LENGTH = 2;

export default function ProductsPage() {
  const router = useRouter();
  const can = useCan();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  const [itemType, setItemType] = useState<ItemType | "">("");
  const [status, setStatus] = useState<ItemStatusFilter>("active");

  const { data, isLoading, isPlaceholderData } = useItems({
    page,
    limit: PAGE_SIZE,
    search: debouncedSearch.length >= MIN_SEARCH_LENGTH ? debouncedSearch : undefined,
    itemType: itemType || undefined,
    status,
  });
  const deactivateItem = useDeactivateItem();
  const reactivateItem = useReactivateItem();
  const deleteItem = useDeleteItem();
  const { ask, dialog } = useConfirmAction();

  // The Actions column only exists when at least one row has a list action to show.
  const showActions = Boolean(data?.items.some((i) => i.allowedActions?.some((a) => a !== "edit")));
  const columnCount = showActions ? 7 : 6;

  const handleDelete = (item: Item) =>
    ask({
      title: `Delete "${item.name}"?`,
      description:
        "This removes it for good. It only works when no transaction uses it; otherwise disable it instead.",
      run: (done) => deleteItem.mutate(item.id, { onSettled: done }),
    });

  const handleToggle = (item: Item) =>
    ask(
      item.status === "active"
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
    <>
      <PageHeader
        title="Products & Services"
        description="The catalogue staff pick from when recording a transaction."
        action={
          can("item:create") ? (
            <Button
              leftIcon={<Plus className="size-4" />}
              onClick={() => router.push("/products/new")}
            >
              Product
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44">
          <Select
            aria-label="Type"
            value={itemType}
            onChange={(e) => {
              setItemType(e.target.value as ItemType | "");
              setPage(1);
            }}
            options={[
              { value: "", label: "All types" },
              { value: "product", label: "Product" },
              { value: "service", label: "Service" },
            ]}
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ItemStatusFilter);
              setPage(1);
            }}
            options={[
              { value: "active", label: "Active" },
              { value: "inactive", label: "Disabled" },
              { value: "all", label: "All" },
            ]}
          />
        </div>
        <div className="w-full sm:w-72">
          <Input
            aria-label="Search products"
            leftIcon={<Search />}
            placeholder="Search products"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      <div className="bg-card rounded-[var(--radius-md)]">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeadCell>Name</TableHeadCell>
              <TableHeadCell className="w-[110px]">Type</TableHeadCell>
              <TableHeadCell>Category</TableHeadCell>
              <TableHeadCell>Subcategory</TableHeadCell>
              <TableHeadCell className="w-[120px] text-right">Price</TableHeadCell>
              <TableHeadCell className="w-[110px]">Status</TableHeadCell>
              {showActions ? (
                <TableHeadCell className="w-[80px] text-right">Actions</TableHeadCell>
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
            ) : data?.items.length ? (
              data.items.map((item) => (
                <TableRow
                  key={item.id}
                  className="cursor-pointer"
                  onClick={() => router.push(`/products/${item.id}`)}
                >
                  <TableCell>
                    <Link
                      href={`/products/${item.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                    >
                      {item.name}
                    </Link>
                  </TableCell>
                  <TableCell className="capitalize text-ink-muted">{item.itemType}</TableCell>
                  <TableCell className="text-ink-muted">{item.category?.name ?? "—"}</TableCell>
                  <TableCell className="text-ink-muted">{item.subcategory?.name ?? "—"}</TableCell>
                  <TableCell className="tabular text-right font-semibold">
                    {formatCurrencyExact(item.defaultPrice)}
                  </TableCell>
                  <TableCell>
                    <Badge tone={item.status === "active" ? "success" : "neutral"}>
                      {item.status === "active" ? "Active" : "Disabled"}
                    </Badge>
                  </TableCell>
                  {showActions ? (
                    <TableCell>
                      <div className="flex items-center justify-end gap-3">
                        {item.allowedActions?.some((a) => a === "deactivate" || a === "reactivate") ? (
                          <button
                            aria-label={`${item.status === "active" ? "Disable" : "Enable"} ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggle(item);
                            }}
                            className="rounded-[var(--radius-sm)] text-ink-faint transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                          >
                            {item.status === "active" ? (
                              <PowerOff className="size-4" />
                            ) : (
                              <Power className="size-4" />
                            )}
                          </button>
                        ) : null}
                        {item.allowedActions?.includes("delete") ? (
                          <button
                            aria-label={`Delete ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(item);
                            }}
                            className="rounded-[var(--radius-sm)] text-ink-faint transition-colors hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columnCount} className="py-10 text-center text-ink-muted">
                  No products found. Create one to get started.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {data && data.total > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-body-sm text-ink-muted">
            Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, data.total)} of{" "}
            {data.total}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              disabled={isPlaceholderData || page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {dialog}
    </>
  );
}
