import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useToday } from "@/lib/useToday";

afterEach(() => vi.useRealTimers());

describe("useToday", () => {
  it("moves to the new day at local midnight", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 23, 59, 0));
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe("2026-12-22");
    act(() => vi.advanceTimersByTime(2 * 60_000));
    expect(result.current).toBe("2026-12-23");
    act(() => vi.advanceTimersByTime(24 * 3_600_000));
    expect(result.current).toBe("2026-12-24");
  });

  it("catches up when the tab becomes visible or the window gets focus", () => {
    vi.useFakeTimers({ toFake: ["Date"] }); // timers don't run, like a sleeping laptop
    vi.setSystemTime(new Date(2026, 11, 22, 10, 0, 0));
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2026, 11, 24, 8, 0, 0));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(result.current).toBe("2026-12-24");
    vi.setSystemTime(new Date(2026, 11, 25, 8, 0, 0));
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(result.current).toBe("2026-12-25");
  });
});
