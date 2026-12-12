import { beforeEach, describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock("@/services/api/axios", () => ({ api: http }));

import {
  createItem,
  deactivateItem,
  fetchItemOptions,
  fetchItems,
  isValidPrice,
  reactivateItem,
  updateItem,
  type ItemInput,
} from "./items-service";

const input: ItemInput = {
  name: "Spiral Binding",
  itemType: "service",
  categoryId: "c1",
  subcategoryId: null,
  defaultPrice: "50.00",
};

describe("items service", () => {
  beforeEach(() => {
    http.get.mockReset();
    http.post.mockReset();
    http.patch.mockReset();
  });

  it("maps a list response and its paging meta", async () => {
    const rows = [{ id: "i1" }];
    http.get.mockResolvedValue({ data: { data: rows, meta: { page: 2, limit: 10, total: 11, totalPages: 2 } } });

    await expect(fetchItems({ page: 2, limit: 10, status: "all" })).resolves.toEqual({
      items: rows,
      page: 2,
      limit: 10,
      total: 11,
      totalPages: 2,
    });
    expect(http.get).toHaveBeenCalledWith("/items", { params: { page: 2, limit: 10, status: "all" } });
  });

  it("loads active items for the picker", async () => {
    const rows = [{ id: "i1" }];
    http.get.mockResolvedValue({ data: { data: rows } });

    await expect(fetchItemOptions()).resolves.toBe(rows);
    expect(http.get).toHaveBeenCalledWith("/items", { params: { limit: 100, status: "active" } });
  });

  it("creates, edits, disables and enables through the item endpoints", async () => {
    http.post.mockResolvedValue({ data: { data: { id: "i1" } } });
    http.patch.mockResolvedValue({ data: { data: { id: "i1" } } });

    await createItem(input);
    expect(http.post).toHaveBeenLastCalledWith("/items", input);
    await updateItem({ id: "i1", input });
    expect(http.patch).toHaveBeenCalledWith("/items/i1", input);
    await deactivateItem("i1");
    expect(http.post).toHaveBeenLastCalledWith("/items/i1/deactivate");
    await reactivateItem("i1");
    expect(http.post).toHaveBeenLastCalledWith("/items/i1/reactivate");
  });

  it("propagates a failed request", async () => {
    http.get.mockRejectedValueOnce(new Error("forbidden"));
    const outcome = await fetchItems().then(
      () => "resolved",
      (error: Error) => error.message,
    );
    expect(outcome).toBe("forbidden");
  });
});

describe("isValidPrice", () => {
  it.each(["0", "50", "49.5", "49.50", "123456789012.99"])("accepts %s", (value) => {
    expect(isValidPrice(value)).toBe(true);
  });

  it.each(["", "-1", "1.234", "abc", "1,000", "1234567890123"])("rejects %s", (value) => {
    expect(isValidPrice(value)).toBe(false);
  });
});
