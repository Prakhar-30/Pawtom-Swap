import "./companion.css";

import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { onCatMood, setCompanion, useCompanion } from "../../lib/companion";
import { CatActor, type CatMode } from "../art/CatActor";
import { CatO } from "../art/Logo";

// The corner cat (desktop). It does not travel around the page: the cats in the hero and the cyan band are drawn in
// place, inside the page. This one sits in the bottom-left gutter, peeking up from the edge, and ducks down out of
// sight whenever a page cat is on screen, so there is only ever one. Its life is in the drawing (CatActor). It acts
// out what the app is doing through catMood(): grooming while a transaction is pending, happy when one lands,
// "dead" (the other outcome) for a moment when one fails. Over a band it takes that band's palette.

const PAGE = 1180;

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
  const prefs = useCompanion();
  const loc = useLocation();
  const [mounted, setMounted] = useState(false);
  const [dock, setDock] = useState(0);
  const [wide, setWide] = useState(false);
  const [pageCat, setPageCat] = useState(false);
  const [tone, setTone] = useState<string | undefined>();
  const [mode, setMode] = useState<CatMode>("live");
  const [lift, setLift] = useState(false);
  const hidden = prefs.cat === "hidden";
  const paused = prefs.motion === "paused";

  // Dock size: the gutter beside the page column (desktop only; phones have no room for a corner cat).
  const measure = useCallback(() => {
    const W = window.innerWidth;
    setWide(W >= 900);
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
      raf = requestAnimationFrame(() => setTone(toneAt(12 + dock / 2, window.innerHeight - dock * 0.3)));
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", check);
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
  const shown = dock > 0 && !hidden;
  const down = pageCat && mode === "live"; // a mood always shows, even with a page cat on screen
  // The controls stand wherever something loops: beside the dock, and on the landing on larger screens.
  const showControls = dock > 0 || (shell === "landing" && wide);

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
      {showControls ? (
        <div className="companion-controls" style={{ left: shown ? 12 + dock + 8 : 12 }}>
          <button
            type="button"
            className="cc-btn"
            aria-pressed={paused}
            onClick={() => setCompanion({ motion: paused ? "on" : "paused" })}
            title={paused ? "Play motion" : "Pause motion"}
          >
            <span className="visually-hidden">{paused ? "Play motion" : "Pause motion"}</span>
            {paused ? (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="M5 3.5v9M11 3.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            )}
          </button>
          {dock > 0 ? (
            <button type="button" className="cc-btn" onClick={() => setCompanion({ cat: hidden ? "shown" : "hidden" })} title={hidden ? "Show the cat" : "Hide the cat"}>
              <span className="visually-hidden">{hidden ? "Show the cat" : "Hide the cat"}</span>
              {hidden ? (
                <CatO size={16} />
              ) : (
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              )}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
