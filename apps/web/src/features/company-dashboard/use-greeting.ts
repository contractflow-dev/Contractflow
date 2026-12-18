"use client";

import { useEffect, useState } from "react";

/** How long the dashboard greets before its heading names the page. */
export const GREETING_MS = 4_000;

/** Set once the dashboard has greeted in this browser tab's session. */
export const GREETED_KEY = "contractflow:dashboard-greeted";

function alreadyGreeted(): boolean {
  try {
    return window.sessionStorage.getItem(GREETED_KEY) === "1";
  } catch {
    // Storage can be unavailable (private modes); greet as if new.
    return false;
  }
}

function markGreeted() {
  try {
    window.sessionStorage.setItem(GREETED_KEY, "1");
  } catch {
    // Without storage the greeting simply shows again next time.
  }
}

/**
 * Whether the dashboard still greets the user. Only the first visit of a
 * session greets ("Good morning, Ari"), for a few seconds; after that, and
 * on every later visit in the same tab, the heading names the page
 * ("Overview"). A new tab or a new sign-in session greets again.
 *
 * The dashboard only renders in the browser (after the company loads), so
 * reading sessionStorage while starting is safe.
 */
export function useGreeting(durationMs = GREETING_MS): boolean {
  const [greeting, setGreeting] = useState(() => !alreadyGreeted());
  useEffect(() => {
    if (!greeting) return;
    // Counted as seen as soon as it shows, even if the user leaves early.
    markGreeted();
    const timer = setTimeout(() => setGreeting(false), durationMs);
    return () => clearTimeout(timer);
  }, [greeting, durationMs]);
  return greeting;
}
