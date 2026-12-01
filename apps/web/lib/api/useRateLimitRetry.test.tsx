// @vitest-environment jsdom
import assert from "node:assert/strict";

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, test, vi } from "vitest";

import { RATE_LIMITED_ERROR_CODE } from "@/lib/api/rate-limit";
import { rateLimitCoordinator } from "@/lib/api/rate-limit-coordinator";
import { useRateLimitRetry } from "@/lib/api/useRateLimitRetry";

function rateLimitedError(retryAfterSeconds: number) {
  return {
    response: {
      data: { code: RATE_LIMITED_ERROR_CODE, family: "read" },
      headers: { "retry-after": String(retryAfterSeconds) },
      status: 429,
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
  vi.spyOn(Math, "random").mockReturnValue(0);
  rateLimitCoordinator.reset();
});

afterEach(() => {
  rateLimitCoordinator.reset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("tracks an extended shared window from another widget and delays retry accordingly", () => {
  const onRetry = vi.fn();
  const errorA = rateLimitedError(10);

  const { result, unmount } = renderHook(() =>
    useRateLimitRetry(errorA, { onRetry }),
  );
  assert.equal(result.current.secondsRemaining, 10);

  // One second later, another widget hits a stricter 30s limiter family.
  act(() => {
    vi.advanceTimersByTime(1000);
    rateLimitCoordinator.register({
      family: "write",
      retryAfterKnown: true,
      retryAfterMs: 30_000,
      retryAfterSeconds: 30,
    });
  });

  // Widget A adopts the extended 30s window instead of firing at 10s.
  assert.equal(result.current.secondsRemaining, 30);

  act(() => {
    vi.advanceTimersByTime(15_000);
  });
  assert.equal(onRetry.mock.calls.length, 0);
  assert.equal(result.current.isResuming, false);

  act(() => {
    vi.advanceTimersByTime(16_000);
  });
  assert.equal(onRetry.mock.calls.length, 1);
  assert.equal(result.current.isResuming, true);

  unmount();
});
