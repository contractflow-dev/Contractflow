// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { FormEvent } from "react";
import { useSearchTerm } from "./use-search-term";

const submitEvent = () =>
  ({ preventDefault: vi.fn() }) as unknown as FormEvent<HTMLFormElement>;

describe("useSearchTerm", () => {
  it("applies what is typed only when the search is submitted", () => {
    const onApply = vi.fn();
    const { result } = renderHook(() => useSearchTerm(onApply));

    act(() => result.current.setInput("  pipeline "));
    // Typing alone changes nothing the list asks for.
    expect(result.current.term).toBe("");
    expect(onApply).not.toHaveBeenCalled();

    const event = submitEvent();
    act(() => result.current.submit(event));
    expect(event.preventDefault).toHaveBeenCalled();
    expect(result.current.term).toBe("pipeline");
    expect(onApply).toHaveBeenCalledOnce();
  });

  it("does nothing when the same search is submitted again", () => {
    const onApply = vi.fn();
    const { result } = renderHook(() => useSearchTerm(onApply));
    act(() => result.current.setInput("jetty"));
    act(() => result.current.submit(submitEvent()));
    act(() => result.current.setInput("jetty  "));
    act(() => result.current.submit(submitEvent()));
    expect(onApply).toHaveBeenCalledOnce();
  });

  it("clears the box and the search at once", () => {
    const onApply = vi.fn();
    const { result } = renderHook(() => useSearchTerm(onApply));
    act(() => result.current.setInput("jetty"));
    act(() => result.current.submit(submitEvent()));

    act(() => result.current.clear());
    expect(result.current.input).toBe("");
    expect(result.current.term).toBe("");
    expect(onApply).toHaveBeenCalledTimes(2);
  });
});
