// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { FormEvent } from "react";
import { SEARCH_DELAY_MS, useSearchTerm } from "./use-search-term";

const submitEvent = () =>
  ({ preventDefault: vi.fn() }) as unknown as FormEvent<HTMLFormElement>;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup() {
  const onApply = vi.fn();
  const hook = renderHook(() => useSearchTerm(onApply));
  const type = (value: string) =>
    act(() => hook.result.current.setInput(value));
  const pause = (ms = SEARCH_DELAY_MS) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  return { hook, onApply, type, pause };
}

describe("useSearchTerm", () => {
  it("applies once typing has paused, not on every keystroke", () => {
    const { hook, onApply, type, pause } = setup();
    for (const typed of ["p", "pi", "pip", "pipe"]) {
      type(typed);
      pause(200);
    }
    // Still typing: nothing sent.
    expect(hook.result.current.term).toBe("");
    expect(onApply).not.toHaveBeenCalled();

    pause();
    expect(hook.result.current.term).toBe("pipe");
    expect(onApply).toHaveBeenCalledOnce();
  });

  it("treats a single letter as no search", () => {
    const { hook, onApply, type, pause } = setup();
    type("p");
    pause();
    expect(hook.result.current.term).toBe("");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("sends nothing for the same text in another case or spacing", () => {
    const { hook, onApply, type, pause } = setup();
    type("jetty works");
    pause();
    type("  Jetty   WORKS ");
    pause();
    expect(hook.result.current.term).toBe("jetty works");
    expect(onApply).toHaveBeenCalledOnce();
  });

  it("applies at once on Enter, without waiting for the pause", () => {
    const { hook, onApply, type } = setup();
    type("camp");
    const event = submitEvent();
    act(() => hook.result.current.submit(event));
    expect(event.preventDefault).toHaveBeenCalled();
    expect(hook.result.current.term).toBe("camp");
    expect(onApply).toHaveBeenCalledOnce();
  });

  it("clears the box and the search at once", () => {
    const { hook, onApply, type, pause } = setup();
    type("jetty");
    pause();
    act(() => hook.result.current.clear());
    expect(hook.result.current.input).toBe("");
    expect(hook.result.current.term).toBe("");
    expect(onApply).toHaveBeenCalledTimes(2);
    // The old pause never brings it back.
    pause();
    expect(hook.result.current.term).toBe("");
  });
});
