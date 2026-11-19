import { useEffect } from "react";

// Which way a page change goes, for the page transition. The site reads left to right in the app's own order
// (landing, Swap, Pool, Portfolio, Analytics, Docs): going right slides the page in from the right, going back
// slides it in from the left, and stepping from the landing into the app (or out again) rises (or falls) instead.
// The direction is written to html[data-nav-dir] just before the navigation, where the transition CSS reads it.

const ORDER: [string, number][] = [
  ["/docs", 6],
  ["/analytics", 5],
  ["/portfolio", 4],
  ["/pool/", 3.5], // a position or a new one: deeper than the pool list
  ["/pool", 3],
  ["/swap", 2],
  ["/", 1],
];
const rank = (path: string) => (ORDER.find(([p]) => (p === "/" ? path === "/" : path === p || path.startsWith(p))) ?? ["", 2])[1];

function direction(from: string, to: string): string {
  if (from === to) return "none";
  const a = rank(from);
  const b = rank(to);
  if (a === 1 && b > 1 && b < 6) return "enter";
  if (b === 1 && a > 1 && a < 6) return "leave";
  return b < a ? "back" : "forward";
}

const set = (dir: string) => {
  document.documentElement.dataset.navDir = dir;
};

/** Keep html[data-nav-dir] up to date for link clicks and the browser's back and forward buttons. */
export function useNavDirection() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== location.origin) return;
      set(direction(location.pathname, a.pathname));
    };
    const onPop = () => set("back");
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    set("forward");
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
}
