import { describe, expect, it } from "vitest";
import { navItems, visibleNavItems } from "./navigation";

const labels = (permissions: string[]): string[] =>
  visibleNavItems(navItems, permissions).map((item) => item.label);

describe("visibleNavItems", () => {
  it("shows nothing that needs a permission to a user with none", () => {
    expect(labels([])).toEqual([]);
  });

  it("shows only the entries the permissions unlock, in menu order", () => {
    expect(labels(["customer:view", "dashboard:view"])).toEqual(["Dashboard", "Customers"]);
  });

  it("accepts either transaction view permission", () => {
    expect(labels(["transaction:view_own"])).toEqual(["Transactions"]);
    expect(labels(["transaction:view_all"])).toEqual(["Transactions"]);
  });

  it("shows every entry to a user holding all the permissions", () => {
    const all = navItems.flatMap((item) => (item.permission ? item.permission.split("|") : []));
    expect(labels(all)).toEqual(navItems.map((item) => item.label));
  });

  it("gates every menu entry behind a permission", () => {
    expect(navItems.filter((item) => !item.permission)).toEqual([]);
  });
});
