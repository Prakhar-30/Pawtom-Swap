import "./companion.css";

import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { onCatMood } from "../../lib/companion";
import { CatActor, type CatMode } from "../art/CatActor";

// The corner cat (desktop). It does not travel around the page: the cats in the hero and the cyan band are drawn in
// place, inside the page. This one sits in the bottom-left gutter, peeking up from the edge, and ducks down out of
// sight whenever a page cat is on screen (so there is only ever one) or there is text or a control under the corner
// (a footer, the edge of a narrow page), so it never covers anything. Its life is in the drawing (CatActor). It acts
// out what the app is doing through catMood(): grooming while a transaction is pending, happy when one lands,
// "dead" (the other outcome) for a moment when one fails. Over a band it takes that band's palette.

const PAGE = 1180;

// Anything a person reads or uses. If one sits where the cat would peek, the cat ducks out of its way.
const CONTENT = "p, a, button, input, select, textarea, label, h1, h2, h3, h4, li, dt, dd, td, th, code, pre, img, svg, canvas, [role=slider]";

/** An element that holds visible text itself (a footer's line, a label in a span). */
const hasOwnText = (el: Element) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "");

/** Is there text or a control under the visible part of the docked cat? Samples a fine grid over that area. */
function contentUnder(left: number, size: number): boolean {
  const H = window.innerHeight;
  const top = H - size * 0.66;
  // Every 12 px down and five columns across, so even a single line of small text cannot slip between samples.
  for (let y = top + 4; y < H; y += 12)
    for (const fx of [0.12, 0.32, 0.52, 0.72, 0.92]) {
      const x = left + size * fx;
      for (const el of document.elementsFromPoint(x, y)) {
        if (el.closest(".companion")) continue;
        if (el.closest(CONTENT) || hasOwnText(el)) return true;
        break; // the first thing under the cat is background
      }
    }
  return false;
}

function toneAt(x: number, y: number): string | undefined {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest(".companion")) continue;
    if (el.closest(".band-inverse")) return "inverse";
    if (el.closest(".band-accent")) return "accent";
    return undefined;
  }
  return undefined;
}

export function Companion({ shell }: { shell: "landing" | "app" | "docs" }) {
  const loc = useLocation();
  const [mounted, setMounted] = useState(false);
  const [dock, setDock] = useState(0);
  const [pageCat, setPageCat] = useState(false);
  const [tone, setTone] = useState<string | undefined>();
  const [blocked, setBlocked] = useState(false);
  const [mode, setMode] = useState<CatMode>("live");
  const [lift, setLift] = useState(false);

  // Dock size: the gutter beside the page column (desktop only; phones have no room for a corner cat).
  const measure = useCallback(() => {
    const W = window.innerWidth;
    setDock(shell === "docs" || W < 900 ? 0 : Math.round(Math.max(88, Math.min(160, ((W - PAGE) / 2) * 1.15))));
  }, [shell]);
  useEffect(() => {
    setMounted(true);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  // Only one cat at a time: duck down while a page cat (data-cat-slot) is on screen.
  useEffect(() => {
    if (!mounted) return;
    const vis = new Map<Element, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => vis.set(e.target, e.intersectionRatio > 0.2));
        setPageCat([...vis.values()].some(Boolean));
      },
      { threshold: [0, 0.2, 0.5] },
    );
    const t = setTimeout(() => document.querySelectorAll("[data-cat-slot]").forEach((el) => io.observe(el)), 60);
    setPageCat(false);
    return () => {
      clearTimeout(t);
      io.disconnect();
    };
  }, [mounted, loc.pathname]);

  // The palette of whatever band is behind the dock.
  useEffect(() => {
    if (!mounted || !dock) return;
    let raf = 0;
    const check = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setTone(toneAt(12 + dock / 2, window.innerHeight - dock * 0.3));
        setBlocked(contentUnder(12, dock));
      });
    };
    check();
    const late = setTimeout(check, 400); // after the route's content has rendered
    // Data arrives later still (a table replacing its skeleton): re-check whenever the page's content changes.
    // check() is coalesced to one read per frame, so a burst of mutations costs one measurement.
    const mo = new MutationObserver(check);
    mo.observe(document.getElementById("main") ?? document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(late);
      mo.disconnect();
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [mounted, dock, loc.pathname]);

  // Moods from the app.
  useEffect(() => {
    if (!mounted) return;
    let back = 0;
    const off = onCatMood((m) => {
      clearTimeout(back);
      if (m === "pending") setMode("groom");
      else if (m === "happy") {
        setMode("happy");
        back = window.setTimeout(() => setMode("live"), 2600);
      } else if (m === "error") {
        setMode("dead");
        back = window.setTimeout(() => setMode("live"), 2600);
      } else setMode("live");
    });
    return () => {
      off();
      clearTimeout(back);
    };
  }, [mounted]);

  if (!mounted) return null;
  const shown = dock > 0;
  // Duck while a page cat is on screen or there is something to read under the corner; a mood always shows.
  const down = (pageCat || blocked) && mode === "live";

  return (
    <>
      {shown ? (
        <div
          className={["companion", tone ? `companion-on-${tone}` : ""].filter(Boolean).join(" ")}
          data-down={down || undefined}
          data-lift={lift || undefined}
          style={{ width: dock, height: dock }}
          onPointerEnter={() => setLift(true)}
          onPointerLeave={() => setLift(false)}
        >
          <CatActor mode={mode} size="fill" track interactive />
        </div>
      ) : null}
    </>
  );
}
