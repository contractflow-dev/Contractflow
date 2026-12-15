"use client";

import { useEffect, type ReactNode } from "react";
import { RiCloseLine } from "@remixicon/react";
import { Button } from "@workspace/ui/components/button";

/**
 * The actions for ticked rows, held at the bottom of the screen while the
 * list scrolls, so they stay beside whichever rows are being ticked. It
 * appears with the first tick and goes with the last; Esc clears the
 * selection. Place it straight after the list, outside any card (a card
 * clips it).
 */
export function SelectionBar({
  count,
  label,
  noun,
  status,
  onClear,
  children,
}: {
  count: number;
  /** Names the bar for assistive technology, such as "Selected contracts". */
  label: string;
  /** What is ticked, singular and plural: ["contract", "contracts"]. */
  noun: readonly [string, string];
  /** Replaces the count while an action runs, such as "Removing… 3 of 12". */
  status?: string;
  onClear: () => void;
  /** The actions, as buttons. */
  children: ReactNode;
}) {
  const open = count > 0;

  useEffect(() => {
    if (!open) return;
    // Lifts the toasts above the bar while it is open.
    const root = document.documentElement;
    root.dataset.selectionBar = "";
    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog or menu handles its own Esc.
      const target = event.target as Element | null;
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        target?.closest('[role="dialog"],[role="alertdialog"],[role="menu"]')
      ) {
        return;
      }
      onClear();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      delete root.dataset.selectionBar;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClear]);

  return (
    <div className="pointer-events-none sticky bottom-4 z-20 flex justify-center">
      {/* Always mounted, so the count is announced as it changes. */}
      <p aria-live="polite" className="sr-only">
        {open ? `${count} ${noun[count === 1 ? 0 : 1]} selected` : ""}
      </p>
      {open ? (
        <div
          role="region"
          aria-label={label}
          className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-2xl border bg-popover p-2 ps-4 text-popover-foreground shadow-lg ring-1 ring-foreground/5 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 dark:ring-foreground/10"
        >
          <p className="me-2 text-sm font-medium whitespace-nowrap tabular-nums">
            {status ?? `${count} selected`}
          </p>
          {children}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Clear selection"
            title="Clear selection (Esc)"
            onClick={onClear}
          >
            <RiCloseLine aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
