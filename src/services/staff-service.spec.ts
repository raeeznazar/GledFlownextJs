import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/services/api/axios", () => ({ api: { get } }));

import { fetchStaff, fetchStaffMember } from "./staff-service";

describe("fetchStaffMember", () => {
  beforeEach(() => get.mockReset());

  it("requests the user detail endpoint and unwraps the envelope data", async () => {
    const member = { id: "u1", name: "Asha", permissions: ["transaction:create"] };
    get.mockResolvedValue({ data: { data: member } });

    await expect(fetchStaffMember("u1")).resolves.toBe(member);
    expect(get).toHaveBeenCalledWith("/users/u1");
  });
});

describe('fetchStaff', () => {
  beforeEach(() => get.mockReset());

  it('pages through every result instead of stopping at 100 users', async () => {
    get
      .mockResolvedValueOnce({ data: { data: [{ id: 'u1' }], meta: { page: 1, totalPages: 2 } } })
      .mockResolvedValueOnce({ data: { data: [{ id: 'u2' }], meta: { page: 2, totalPages: 2 } } });

    await expect(fetchStaff()).resolves.toEqual([{ id: 'u1' }, { id: 'u2' }]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][1].params).toMatchObject({ page: 2, limit: 100 });
  });

  it('makes a single request when the response has no paging meta', async () => {
    get.mockResolvedValue({ data: { data: [{ id: 'u1' }] } });

    await expect(fetchStaff()).resolves.toEqual([{ id: 'u1' }]);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
