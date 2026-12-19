"use client";

import { useState, type FormEvent } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

/** How long typing must pause before the search applies. */
export const SEARCH_DELAY_MS = 500;
/** Shorter text counts as no search, so one letter never scans everything. */
export const SEARCH_MIN_LENGTH = 2;

/** The text a search is for: trimmed, with runs of spaces made single. */
export const normalizeSearch = (value: string) =>
  value.trim().replace(/\s+/g, " ");

/**
 * A search box that applies as the user types, sparingly: once typing has
 * paused for `SEARCH_DELAY_MS`, and only for at least `SEARCH_MIN_LENGTH`
 * characters (less counts as no search). The same text again, in another
 * case or spacing, sends nothing. Enter and clearing apply at once.
 *
 * `onApply` runs whenever the applied term changes, such as resetting to
 * page 1.
 */
export function useSearchTerm(
  onApply?: () => void,
  /** A search already applied, such as one saved from an earlier visit. */
  initial = "",
) {
  const [input, setInput] = useState(initial);
  const [term, setTerm] = useState(initial);

  const apply = (value: string) => {
    // The database compares without case, so neither do repeats.
    if (value.toLowerCase() === term.toLowerCase()) return;
    setTerm(value);
    onApply?.();
  };

  const typed = normalizeSearch(input);
  const debounced = useDebouncedValue(
    typed.length >= SEARCH_MIN_LENGTH ? typed : "",
    SEARCH_DELAY_MS,
  );
  // Each new pause applies once, in the render that sees it, so the list
  // never asks for the old page with the new term.
  const [lastPause, setLastPause] = useState(debounced);
  if (lastPause !== debounced) {
    setLastPause(debounced);
    apply(debounced);
  }

  return {
    /** What is typed in the box. */
    input,
    setInput,
    /** The search the results are for. */
    term,
    /** Enter applies what is typed straight away. */
    submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      apply(typed);
    },
    /** Empties the box and shows everything again, at once. */
    clear() {
      setInput("");
      apply("");
    },
  };
}
