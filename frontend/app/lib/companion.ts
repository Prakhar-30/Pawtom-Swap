import { useSyncExternalStore } from "react";

// The companion cat's settings and its mood channel.
//
// Settings: whether ambient motion plays, and whether the cat is shown. Nothing on the page sets them at the moment
// (the Pause and Hide controls were removed); setCompanion() remains for a future settings entry. "paused" sets
// html[data-motion="paused"], which the CSS loops honour, and the cat's own timelines read it too.
//
// Moods: any part of the app can tell the cat what is happening (a transaction pending, done or failed) with
// catMood(); the cat reacts if it is on screen. Nothing depends on it.

type Prefs = { motion: "on" | "paused"; cat: "shown" | "hidden" };
const KEY = "pawtom-companion";
const DEFAULTS: Prefs = { motion: "on", cat: "shown" };

let prefs: Prefs = DEFAULTS;
const listeners = new Set<() => void>();

function apply() {
  if (typeof document !== "undefined") {
    if (prefs.motion === "paused") document.documentElement.dataset.motion = "paused";
    else delete document.documentElement.dataset.motion;
  }
}
if (typeof window !== "undefined") {
  // The on-page Pause and Hide controls were removed, so a saved "paused" or "hidden" could never be undone: start
  // from the defaults and forget anything stored. Reduced motion still turns the ambient motion off.
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  prefs = DEFAULTS;
  apply();
}

export function setCompanion(next: Partial<Prefs>) {
  prefs = { ...prefs, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* not stored: still applies for this visit */
  }
  apply();
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** The settings, with SSR-safe defaults (the server always renders the default state). */
export function useCompanion(): Prefs {
  return useSyncExternalStore(subscribe, () => prefs, () => DEFAULTS);
}

export type CatMood = "pending" | "happy" | "error" | "idle";
const EVENT = "pawtom:mood";
/** Tell the cat what just happened. Safe to call anywhere; a no-op on the server. */
export function catMood(mood: CatMood) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<CatMood>(EVENT, { detail: mood }));
}
export function onCatMood(fn: (m: CatMood) => void) {
  const h = (e: Event) => fn((e as CustomEvent<CatMood>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
