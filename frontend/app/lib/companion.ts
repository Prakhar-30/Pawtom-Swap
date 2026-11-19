import { useSyncExternalStore } from "react";

// The companion cat's settings and its mood channel.
//
// Settings (remembered per browser): whether ambient motion plays, and whether the cat is shown. "Pause motion" is
// the one switch for every looping animation on the site (WCAG 2.2.2): it sets html[data-motion="paused"], which
// the CSS loops honour, and the cat's own timelines read it too.
//
// Moods: any part of the app can tell the cat what is happening (a transaction pending, done or failed) with
// catMood(); the cat reacts if it is on screen. Nothing depends on it.

type Prefs = { motion: "on" | "paused"; cat: "shown" | "hidden" };
const KEY = "pawtom-companion";
const DEFAULTS: Prefs = { motion: "on", cat: "shown" };

let prefs: Prefs = DEFAULTS;
const listeners = new Set<() => void>();

function read(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && (v.motion === "on" || v.motion === "paused") && (v.cat === "shown" || v.cat === "hidden")) return v;
  } catch {
    /* private mode or bad data: defaults */
  }
  return DEFAULTS;
}
function apply() {
  if (typeof document !== "undefined") {
    if (prefs.motion === "paused") document.documentElement.dataset.motion = "paused";
    else delete document.documentElement.dataset.motion;
  }
}
if (typeof window !== "undefined") {
  prefs = read();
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
