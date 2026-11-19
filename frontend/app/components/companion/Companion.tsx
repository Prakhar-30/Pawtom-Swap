import "../art/art.css";
import "../art/motion.css";
import "./companion.css";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLocation } from "react-router";
import { onCatMood, setCompanion, useCompanion } from "../../lib/companion";
import { CatO } from "../art/Logo";
import { PawtomFigure, PawtomTail } from "../art/Pawtom";
import { FIG_BODY, FIG_TAIL, FIG_TAIL_W } from "../art/geometry";

gsap.registerPlugin(useGSAP);

// Pawtom, the companion. One cat for the whole site that goes where you go.
//
// Where it sits: any element with data-cat-slot is a place the cat may occupy (the hero, the cyan band). While one
// is on screen the cat springs into it at that size; otherwise it walks back to its dock in the bottom-left corner,
// where it peeks up from the edge (desktop only: on phones the screen is the app). A spring follower does all of
// it, so the cat trails behind a scroll a little and leans into its moves, like something alive.
//
// What it does: breathes, sways its tail, blinks, tilts its head and looks at the pointer; falls asleep when you
// are idle; and reacts to the app through catMood() (rings ripple while a transaction is pending, it hops and is
// measured when one lands, it shakes its head when one fails). Pointing at it measures it.
//
// The rig is the mascot's own drawing in two pieces: the body, and the tail drawn behind it (with its own level
// sets) so it can sway on its own pivot. Ambient loops stop with the "Pause motion" control (remembered, and shared with every loop on the
// site) and under reduced motion, where the cat holds still poses.

const BASE = 320; // the box the cat is drawn in; it is only ever scaled down from here, so it stays crisp
const PAGE = 1180; // the page column, to size the dock to the gutter beside it
const MAX_SLOT = 380;

type Target = { x: number; y: number; s: number; o: number };

/** The band under a point, so a docked cat can redraw itself in that band's palette (ink on graphite would vanish). */
function toneAt(x: number, y: number): string | undefined {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest(".companion")) continue;
    if (el.closest(".band-inverse")) return "inverse";
    if (el.closest(".band-accent")) return "accent";
    return undefined;
  }
  return undefined;
}

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function Rig({ asleep }: { asleep: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <g className="rig-lean">
      <defs>
        {/* everything but the body: the tail's base stays hidden behind the haunch as it sways */}
        <mask id={`${id}nb`} maskUnits="userSpaceOnUse" x={-60} y={-60} width={360} height={360}>
          <rect x={-60} y={-60} width={360} height={360} fill="#fff" />
          <path d={FIG_BODY} fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#${id}nb)`}>
        <g className="rig-tail">
          <PawtomTail />
        </g>
      </g>
      <g className="rig-body">
        <PawtomFigure detail="full" asleep={asleep} noTail />
      </g>
      {/* hit area: the cat's own outline, so the transparent box around it never blocks a click */}
      <g className="rig-hit">
        <path d={FIG_BODY} />
        <path d={FIG_TAIL} fill="none" strokeWidth={FIG_TAIL_W + 8} />
      </g>
    </g>
  );
}

export function Companion({ shell }: { shell: "landing" | "app" | "docs" }) {
  const prefs = useCompanion();
  const loc = useLocation();
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [mounted, setMounted] = useState(false);
  const [measured, setMeasured] = useState(false);
  const [hover, setHover] = useState(false);
  const [mood, setMood] = useState<"idle" | "pending" | "error">("idle");
  const [asleep, setAsleep] = useState(false);
  const [tone, setTone] = useState<string | undefined>();
  const [reduced, setReduced] = useState(false);
  const [dockSize, setDockSize] = useState(0);
  const hidden = prefs.cat === "hidden";
  const paused = prefs.motion === "paused";

  useEffect(() => {
    setMounted(true);
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const upd = () => setReduced(mq.matches);
    upd();
    mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);

  /* ---------------- where to be: slots and the dock, followed by a spring ---------------- */

  const live = useRef({ x: 0, y: 0, s: 0, o: 0, r: 0, init: false, raf: 0, last: 0 });
  const ratios = useRef(new Map<Element, number>());
  const hoverRef = useRef(false);
  hoverRef.current = hover;

  const target = useCallback((): Target & { tone?: string; dock: number } => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    // The most visible slot, if one is at least half on screen.
    let best: Element | null = null;
    let bestR = 0.5;
    ratios.current.forEach((r, el) => {
      if (r >= bestR && el.isConnected) {
        best = el;
        bestR = r;
      }
    });
    const dock = shell === "docs" || W < 900 ? 0 : Math.round(Math.max(88, Math.min(160, ((W - PAGE) / 2) * 1.15)));
    if (best) {
      const r = (best as Element).getBoundingClientRect();
      const s = Math.min(r.width, r.height, MAX_SLOT);
      return { x: r.left + (r.width - s) / 2, y: r.bottom - s, s, o: 1, tone: (best as HTMLElement).dataset.catTone, dock };
    }
    if (!dock) return { x: 12, y: H + 40, s: 72, o: 0, dock }; // no dock here: the cat steps out of view
    const bar = document.querySelector(".tabbar")?.getBoundingClientRect().height ?? 0;
    const peek = hoverRef.current ? 1 : 0.64; // docked, it peeks: head and shoulders above the edge
    const y = H - bar - dock * peek + 4;
    return { x: 12, y, s: dock, o: 1, dock, tone: toneAt(12 + dock / 2, y + dock * 0.45) };
  }, [shell]);

  const kick = useCallback(() => {
    const L = live.current;
    if (L.raf) return;
    L.last = performance.now();
    const step = (t: number) => {
      const el = box.current;
      if (!el) {
        L.raf = 0;
        return;
      }
      const T = target();
      const dt = Math.min(0.05, (t - L.last) / 1000);
      L.last = t;
      const snap = !L.init || reducedMotion();
      const k = snap ? 1 : 1 - Math.pow(1 - 0.16, dt * 60);
      const dx = T.x - L.x;
      L.x += dx * k;
      L.y += (T.y - L.y) * k;
      L.s += (T.s - L.s) * k;
      L.o += (T.o - L.o) * (snap ? 1 : Math.min(1, k * 1.6));
      L.r = snap ? 0 : gsap.utils.clamp(-9, 9, dx * 0.035);
      L.init = true;
      el.style.transform = `translate3d(${L.x.toFixed(2)}px, ${L.y.toFixed(2)}px, 0) scale(${(L.s / BASE).toFixed(4)})`;
      el.style.opacity = L.o.toFixed(3);
      if (body.current) body.current.style.transform = `rotate(${L.r.toFixed(2)}deg)`;
      setTone((p) => (p === T.tone ? p : T.tone));
      setDockSize((p) => (p === T.dock ? p : T.dock));
      const settled = Math.abs(T.x - L.x) < 0.3 && Math.abs(T.y - L.y) < 0.3 && Math.abs(T.s - L.s) < 0.3 && Math.abs(T.o - L.o) < 0.01;
      L.raf = settled ? 0 : requestAnimationFrame(step);
    };
    L.raf = requestAnimationFrame(step);
  }, [target]);

  // Watch the slots on this page (they mount with the route, so look again after each navigation).
  useEffect(() => {
    if (!mounted) return;
    ratios.current.clear();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => ratios.current.set(e.target, e.isIntersecting ? e.intersectionRatio : 0));
        kick();
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    const t = setTimeout(() => {
      document.querySelectorAll("[data-cat-slot]").forEach((el) => io.observe(el));
      kick();
    }, 60);
    const on = () => kick();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      clearTimeout(t);
      io.disconnect();
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, [mounted, loc.pathname, kick, hidden]);
  useEffect(() => kick(), [hover, kick]);

  /* ---------------- ambient life: breathing, tail, blinks (paused by the motion switch) ---------------- */

  useGSAP(
    () => {
      if (!mounted || hidden || reduced) return;
      const q = gsap.utils.selector(svg);
      const slow = asleep ? 1.7 : 1;
      // On phones every loop is finite (one breath, one sway, one blink) so all motion ends within five seconds
      // and no control has to sit over the page; on larger screens it loops, under the Pause motion control.
      const finite = window.innerWidth < 900;
      const rep = finite ? 1 : -1;
      const tl = [
        gsap.to(q(".rig-body"), { scaleY: 1.024, scaleX: 1.006, svgOrigin: "120 217", duration: 1.9 * slow, ease: "sine.inOut", yoyo: true, repeat: rep }),
        gsap.fromTo(
          q(".rig-tail"),
          { rotation: -7, svgOrigin: "170 210" },
          { rotation: 8, svgOrigin: "170 210", duration: asleep ? 4.2 : 2.2, ease: "sine.inOut", yoyo: true, repeat: rep },
        ),
      ];
      let blink: gsap.core.Tween | null = null;
      const scheduleBlink = () => {
        blink = gsap.delayedCall(gsap.utils.random(2.4, 6.5), () => {
          if (!asleep)
            gsap.to(q(".pt-eye-l, .pt-eye-open"), {
              scaleY: 0.08,
              transformOrigin: "50% 50%",
              duration: 0.08,
              yoyo: true,
              repeat: 1,
              ease: "power1.in",
            });
          if (!finite) scheduleBlink();
        });
      };
      scheduleBlink();
      if (paused) {
        tl.forEach((t) => t.pause());
        blink?.pause();
      }
      return () => blink?.kill();
    },
    { dependencies: [mounted, hidden, reduced, asleep, paused], scope: svg, revertOnUpdate: true },
  );

  /* ---------------- attention: look at the pointer; sleep when nothing happens ---------------- */

  useEffect(() => {
    if (!mounted || hidden) return;
    let idle = 0;
    const wake = () => {
      clearTimeout(idle);
      setAsleep(false);
      idle = window.setTimeout(() => setAsleep(true), 45_000);
    };
    const look = (e: PointerEvent) => {
      wake();
      const el = svg.current;
      if (!el || reducedMotion()) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width * 0.5);
      const dy = e.clientY - (r.top + r.height * 0.35);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260);
      el.style.setProperty("--px", `${((dx / d) * 3 * k).toFixed(2)}px`);
      el.style.setProperty("--py", `${((dy / d) * 2.2 * k).toFixed(2)}px`);
      // The whole cat leans toward the pointer from its feet: one piece, so nothing can come apart.
      gsap.to(el.querySelector(".rig-lean"), {
        rotation: gsap.utils.clamp(-4, 4, dx / 120),
        svgOrigin: "120 217",
        duration: 0.6,
        ease: "power2.out",
        overwrite: "auto",
      });
    };
    wake();
    window.addEventListener("pointermove", look, { passive: true });
    window.addEventListener("keydown", wake);
    window.addEventListener("scroll", wake, { passive: true });
    return () => {
      clearTimeout(idle);
      window.removeEventListener("pointermove", look);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("scroll", wake);
    };
  }, [mounted, hidden]);

  /* ---------------- reactions ---------------- */

  const hop = useCallback((height = 16) => {
    if (!body.current || reducedMotion()) return;
    gsap.timeline()
      .to(body.current, { y: -height, duration: 0.22, ease: "power2.out" })
      .to(body.current, { y: 0, duration: 0.3, ease: "power2.in" });
  }, []);

  useEffect(() => {
    if (!mounted) return;
    let back = 0;
    const off = onCatMood((m) => {
      clearTimeout(back);
      setAsleep(false);
      if (m === "pending") {
        setMood("pending");
        setMeasured(false);
      } else if (m === "happy") {
        setMood("idle");
        setMeasured(true);
        hop(22);
        back = window.setTimeout(() => setMeasured(false), 2600);
      } else if (m === "error") {
        setMood("error");
        setMeasured(false);
        if (body.current && !reducedMotion())
          gsap.fromTo(body.current, { x: 0 }, { keyframes: { x: [-7, 7, -4, 3, 0] }, duration: 0.5, ease: "power1.inOut" });
        back = window.setTimeout(() => setMood("idle"), 1600);
      } else setMood("idle");
    });
    return () => {
      off();
      clearTimeout(back);
    };
  }, [mounted, hop]);

  // A small hop when the page changes: it noticed.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    hop(10);
  }, [loc.pathname, hop]);

  if (!mounted) return null;
  // The controls stand wherever something loops: beside the dock, and on the landing on larger screens.
  const showControls = dockSize > 0 || (shell === "landing" && window.innerWidth >= 900);

  return (
    <>
      {hidden ? null : (
        <div className="companion" ref={box} aria-hidden>
          <div className="companion-body" ref={body}>
            <svg
              ref={svg}
              viewBox="0 0 240 240"
              width={BASE}
              height={BASE}
              className={["pawtom", "companion-svg", tone ? `companion-on-${tone}` : ""].filter(Boolean).join(" ")}
              data-state={measured || hover ? "measured" : "superposed"}
              data-mood={mood}
              onPointerEnter={() => setHover(true)}
              onPointerLeave={() => setHover(false)}
              onClick={() => hop()}
            >
              <Rig asleep={asleep && mood === "idle" && !measured} />
            </svg>
          </div>
        </div>
      )}
      {showControls ? (
        <div className="companion-controls" style={{ left: dockSize && !hidden ? 12 + dockSize + 6 : 12 }}>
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
          <button
            type="button"
            className="cc-btn"
            onClick={() => setCompanion({ cat: hidden ? "shown" : "hidden" })}
            title={hidden ? "Show the cat" : "Hide the cat"}
          >
            <span className="visually-hidden">{hidden ? "Show the cat" : "Hide the cat"}</span>
            {hidden ? (
              <CatO size={16} />
            ) : (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            )}
          </button>
        </div>
      ) : null}
    </>
  );
}
