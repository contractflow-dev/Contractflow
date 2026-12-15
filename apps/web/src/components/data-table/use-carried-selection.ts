"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Ticked rows that outlast the page they were ticked on: moving to another
 * page or changing the sort keeps them, with what is needed to name each.
 * A change of `scope` (the search and filters, which decide what can be
 * picked from) starts afresh, and `onDropped` says how many were let go.
 */
export function useCarriedSelection<T>({
  scope,
  rows,
  getKey,
  onDropped,
}: {
  /** Whatever decides which rows can be picked, as one string. */
  scope: string;
  /** The rows on screen, to take newly ticked items from. */
  rows: readonly T[];
  getKey: (row: T) => string;
  onDropped?: (count: number) => void;
}) {
  const [state, setState] = useState<{
    scope: string;
    items: ReadonlyMap<string, T>;
    /** The last selection the scope dropped, so it's announced once. */
    dropped: { count: number } | null;
  }>({ scope, items: new Map(), dropped: null });

  // A new scope empties the selection while rendering, as React advises
  // for state that follows a prop.
  if (state.scope !== scope) {
    setState({
      scope,
      items: new Map(),
      dropped: state.items.size ? { count: state.items.size } : null,
    });
  }

  const { dropped } = state;
  // `dropped` is a new object for every drop; pass a stable `onDropped`
  // (useCallback) so each is announced once.
  useEffect(() => {
    if (dropped) onDropped?.(dropped.count);
  }, [dropped, onDropped]);

  const items = state.scope === scope ? state.items : EMPTY;

  const setSelected = useCallback(
    (keys: ReadonlySet<string>) =>
      setState((current) => {
        const next = new Map<string, T>();
        for (const key of keys) {
          const item =
            current.items.get(key) ?? rows.find((row) => getKey(row) === key);
          if (item !== undefined) next.set(key, item);
        }
        return { ...current, items: next, dropped: null };
      }),
    [rows, getKey],
  );

  const clear = useCallback(
    () =>
      setState((current) => ({ ...current, items: new Map(), dropped: null })),
    [],
  );

  /** Lets go of these rows, keeping the rest ticked. */
  const release = useCallback(
    (keys: Iterable<string>) =>
      setState((current) => {
        const next = new Map(current.items);
        for (const key of keys) next.delete(key);
        return { ...current, items: next };
      }),
    [],
  );

  return {
    selected: new Set(items.keys()) as ReadonlySet<string>,
    items: [...items.values()],
    setSelected,
    clear,
    release,
  };
}

const EMPTY: ReadonlyMap<string, never> = new Map<string, never>();
