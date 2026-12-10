import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRateLimiter } from "@/lib/auth/rate-limit";

describe("createRateLimiter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is not limited before any failures are recorded", () => {
    const limiter = createRateLimiter({ maxAttempts: 3, windowMs: 1000 });

    expect(limiter.isLimited("key")).toBe(false);
  });

  it("limits once maxAttempts failures have been recorded", () => {
    const limiter = createRateLimiter({ maxAttempts: 2, windowMs: 1000 });

    limiter.recordFailure("key");
    expect(limiter.isLimited("key")).toBe(false);

    limiter.recordFailure("key");
    expect(limiter.isLimited("key")).toBe(true);
  });

  it("tracks separate keys independently", () => {
    const limiter = createRateLimiter({ maxAttempts: 1, windowMs: 1000 });

    limiter.recordFailure("a");
    expect(limiter.isLimited("a")).toBe(true);
    expect(limiter.isLimited("b")).toBe(false);
  });

  it("resets the count once the window has elapsed", () => {
    const limiter = createRateLimiter({ maxAttempts: 1, windowMs: 1000 });

    limiter.recordFailure("key");
    expect(limiter.isLimited("key")).toBe(true);

    vi.advanceTimersByTime(1001);

    expect(limiter.isLimited("key")).toBe(false);
  });

  it("reset() clears the bucket immediately", () => {
    const limiter = createRateLimiter({ maxAttempts: 1, windowMs: 1000 });

    limiter.recordFailure("key");
    expect(limiter.isLimited("key")).toBe(true);

    limiter.reset("key");

    expect(limiter.isLimited("key")).toBe(false);
  });
});
