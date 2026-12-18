// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { GREETED_KEY, GREETING_MS, useGreeting } from "./use-greeting";

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("useGreeting", () => {
  it("greets on the session's first visit, then gives way to the page's name", () => {
    const { result } = renderHook(() => useGreeting());
    expect(result.current).toBe(true);

    act(() => {
      vi.advanceTimersByTime(GREETING_MS - 1);
    });
    expect(result.current).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(false);
  });

  it("names the page straight away on later visits in the same session", () => {
    renderHook(() => useGreeting()).unmount();
    expect(window.sessionStorage.getItem(GREETED_KEY)).toBe("1");

    const { result } = renderHook(() => useGreeting());
    expect(result.current).toBe(false);
    // And it stays so: no greeting comes back later.
    act(() => {
      vi.advanceTimersByTime(GREETING_MS * 2);
    });
    expect(result.current).toBe(false);
  });

  it("counts the greeting as seen even when the user leaves early", () => {
    const { unmount } = renderHook(() => useGreeting());
    act(() => {
      vi.advanceTimersByTime(500);
    });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(renderHook(() => useGreeting()).result.current).toBe(false);
  });

  it("greets every visit when the browser offers no storage", () => {
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    expect(renderHook(() => useGreeting()).result.current).toBe(true);
    expect(renderHook(() => useGreeting()).result.current).toBe(true);
    getItem.mockRestore();
    setItem.mockRestore();
  });
});
