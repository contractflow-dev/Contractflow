"use client";

import { useState, type FormEvent } from "react";

/**
 * A search box whose text applies only when the user asks: pressing the
 * Search button or Enter. Typing alone sends nothing, so a request goes out
 * once per search, not once per pause. Clearing the box applies at once.
 *
 * `onApply` runs whenever the applied term changes, such as resetting to
 * page 1.
 */
export function useSearchTerm(onApply?: () => void) {
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");

  const apply = (value: string) => {
    const next = value.trim();
    if (next === term) return;
    setTerm(next);
    onApply?.();
  };

  return {
    /** What is typed in the box. */
    input,
    setInput,
    /** The search the results are for. */
    term,
    submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      apply(input);
    },
    /** Empties the box and shows everything again. */
    clear() {
      setInput("");
      apply("");
    },
  };
}
