import "./art.css";
import "./actor.css";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useEffect, useId, useRef, useState } from "react";
import { useCompanion } from "../../lib/companion";
import { FIG_BODY, FIG_TAIL, FIG_TAIL_W } from "./geometry";
import { PawtomFigure, PawtomTail } from "./Pawtom";

gsap.registerPlugin(useGSAP);

// Pawtom, acted. The mascot's own drawing with life in it: the cat breathes, sways its tail, blinks, twitches its
// whiskers, flicks an ear, glances about, and now and then yawns or grooms a paw. It can also hold a scene:
//   live    its own idle life (above)
//   groom   licking a raised paw, on a loop: the cat being busy while a transaction is confirmed
//   happy   alive: measured (solid), happy eyes and a smile, a hop and a few sparkles
//   dead    Schrödinger's other outcome: crossed eyes, tongue out, tipped over on its side
// Life loops are paused by the one Pause motion switch and are finite on phones; under reduced motion the cat holds
// the scene's still pose. Groom keeps going while it is shown, because it stands for work in progress.
//
// When nothing is happening (no pointer, key, scroll or touch, and no transaction under way) a tracking cat gets
// bored and plays: it waves, pulls a cheeky blep, chases a butterfly, licks its paw, stretches. If you stay away it
// curls up for a nap, with Zzz drifting up. Any input wakes it with a start.

export type CatMode = "live" | "groom" | "happy" | "dead";

type Props = {
  mode?: CatMode;
  /** Pixel size, or "fill" to fill the parent box. */
  size?: number | "fill";
  /** Pupils follow the pointer. */
  track?: boolean;
  /** Pointing at the cat measures it (fills the right half in). */
  interactive?: boolean;
  className?: string;
};

/** No input for this long and the cat starts to play; this long and it naps. */
const BORED_AFTER = 9_000;
const SLEEP_AFTER = 55_000;

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function CatActor({ mode = "live", size = 240, track, interactive, className }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const svg = useRef<SVGSVGElement>(null);
  const { motion } = useCompanion();
  const [expr, setExpr] = useState<string>("");
  const [hover, setHover] = useState(false);
  const [asleep, setAsleep] = useState(false);
  const [bored, setBored] = useState(false);
  const paused = motion === "paused";

  useGSAP(
    (_ctx, contextSafe) => {
      const el = svg.current;
      if (!el) return;
      const q = gsap.utils.selector(el);
      const still = reduced();
      const finite = window.innerWidth < 900;
      const life = mode === "live" && !still;
      const loops: gsap.core.Animation[] = [];
      const rep = finite ? 1 : -1;

      // Every scene breathes and sways its tail (slowly, unless dead).
      if (!still && mode !== "dead") {
        loops.push(gsap.to(q(".rig-body"), { scaleY: 1.024, scaleX: 1.006, svgOrigin: "120 217", duration: asleep ? 3 : 1.9, ease: "sine.inOut", yoyo: true, repeat: rep }));
        loops.push(
          gsap.fromTo(
            q(".rig-tail"),
            { rotation: -7, svgOrigin: "170 210" },
            { rotation: mode === "happy" ? 14 : 8, svgOrigin: "170 210", duration: mode === "happy" ? 0.6 : 2.3, ease: "sine.inOut", yoyo: true, repeat: rep },
          ),
        );
      }

      if (mode === "groom") {
        setExpr("groom");
        if (!still) {
          const t = gsap.timeline({ repeat: -1, repeatDelay: 0.5 });
          t.fromTo(q(".pt-paw"), { y: 26, rotation: -10, svgOrigin: "95 150" }, { y: 0, rotation: 0, svgOrigin: "95 150", duration: 0.45, ease: "power2.out" })
            .to(q(".rig-lean"), { rotation: -3, svgOrigin: "120 217", duration: 0.4, ease: "power2.out" }, "<")
            // three licks: the tongue reaches out to the paw and back, the paw nudges up each time
            .add(lickCycle(q), ">")
            .add(lickCycle(q), ">")
            .add(lickCycle(q), ">")
            .to(q(".pt-paw"), { y: 26, rotation: -10, svgOrigin: "95 150", duration: 0.4, ease: "power2.in" }, ">0.15")
            .to(q(".rig-lean"), { rotation: 0, svgOrigin: "120 217", duration: 0.4 }, "<");
          loops.push(t);
        } else gsap.set(q(".pt-tongue"), { opacity: 1 });
      } else if (mode === "happy") {
        setExpr("happy");
        if (!still) {
          const t = gsap.timeline();
          t.to(q(".rig-lean"), { y: -14, duration: 0.2, ease: "power2.out" })
            .to(q(".rig-lean"), { y: 0, duration: 0.24, ease: "power2.in" })
            .to(q(".rig-lean"), { y: -8, duration: 0.16, ease: "power2.out" })
            .to(q(".rig-lean"), { y: 0, duration: 0.2, ease: "power2.in" })
            .fromTo(q(".cat-spark"), { scale: 0, opacity: 0, transformOrigin: "50% 50%" }, { scale: 1, opacity: 1, duration: 0.25, stagger: 0.08, ease: "power2.out" }, 0.1)
            .to(q(".cat-spark"), { scale: 0.4, opacity: 0, duration: 0.35, stagger: 0.08, ease: "power2.in" }, 0.7);
          loops.push(t);
        }
      } else if (mode === "dead") {
        setExpr("dead");
        // A wobble, then it rolls onto its side (around its middle, so it stays in frame) and settles on the floor.
        if (still) gsap.set(q(".rig-lean"), { rotation: -90, svgOrigin: "120 128", y: 46 });
        else
          loops.push(
            gsap
              .timeline()
              .to(q(".rig-lean"), { rotation: 8, svgOrigin: "120 128", duration: 0.16, ease: "power2.out" })
              .to(q(".rig-lean"), { rotation: -90, y: 46, svgOrigin: "120 128", duration: 0.5, ease: "power2.in" })
              .to(q(".rig-lean"), { rotation: -84, svgOrigin: "120 128", duration: 0.14, ease: "power1.out" })
              .to(q(".rig-lean"), { rotation: -90, svgOrigin: "120 128", duration: 0.18, ease: "power1.in" }),
          );
      } else setExpr(asleep ? "closed" : "");

      // Asleep: the head drops a little and Zzz drift up, on a loop.
      if (mode === "live" && asleep && !still) {
        gsap.set(q(".rig-lean"), { rotation: 3, y: 3, svgOrigin: "120 217" });
        loops.push(
          gsap.fromTo(
            q(".cat-z"),
            { opacity: 0, y: 0, x: 0, scale: 0.6, transformOrigin: "50% 50%" },
            { keyframes: { opacity: [0, 1, 1, 0], ease: "none" }, y: -26, x: 8, scale: 1.1, duration: 2.6, stagger: { each: 0.85, repeat: -1 }, ease: "sine.out" },
          ),
        );
      }

      // Bored: a bigger bit of play every few seconds, each one once before any repeats.
      let next: gsap.core.Tween | null = null;
      if (life && bored && !asleep && contextSafe) {
        const acts = gsap.utils.shuffle([wave, tease, butterfly, groomOnce, stretch]);
        let i = 0;
        const play = contextSafe(() => {
          const f = acts[i++ % acts.length];
          const d = f(q, setExpr, el);
          next = gsap.delayedCall(d + gsap.utils.random(1.6, 3.2), play);
        });
        next = gsap.delayedCall(0.6, play);
      }

      // Idle life: one small action every few seconds, chosen at random.
      let count = 0;
      const act = () => {
        const r = Math.random();
        if (r < 0.34) blink(q);
        else if (r < 0.52) twitch(q, Math.random() < 0.5 ? "l" : "r");
        else if (r < 0.68) earFlick(q, Math.random() < 0.5 ? "l" : "r");
        else if (r < 0.8) glance(el);
        else if (r < 0.9) tailFlick(q);
        else if (r < 0.96) yawn(setExpr);
        else groomOnce(q, setExpr);
      };
      const schedule = () => {
        next = gsap.delayedCall(gsap.utils.random(2.2, 5.5), () => {
          if (!asleep) act();
          count += 1;
          if (!finite || count < 2) schedule();
        });
      };
      if (life && !bored) schedule();

      if (paused) {
        loops.forEach((l) => l.pause());
        next?.pause();
      }
      return () => {
        next?.kill();
        setExpr("");
      };
    },
    { dependencies: [mode, paused, asleep, bored], scope: svg, revertOnUpdate: true },
  );

  // Pupils follow the pointer. With no input for a while the cat gets bored and plays, then dozes off; any input
  // wakes it (with a start, if it was asleep).
  const asleepRef = useRef(false);
  asleepRef.current = asleep;
  useEffect(() => {
    if (!track || mode !== "live") return;
    let toBored = 0;
    let toSleep = 0;
    const arm = () => {
      clearTimeout(toBored);
      clearTimeout(toSleep);
      toBored = window.setTimeout(() => setBored(true), BORED_AFTER);
      toSleep = window.setTimeout(() => setAsleep(true), SLEEP_AFTER);
    };
    const wake = () => {
      if (asleepRef.current && svg.current && !reduced()) startle(gsap.utils.selector(svg.current));
      setBored(false);
      setAsleep(false);
      arm();
    };
    const look = (e: PointerEvent) => {
      wake();
      const el = svg.current;
      if (!el || reduced()) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width * 0.5);
      const dy = e.clientY - (r.top + r.height * 0.35);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260);
      el.style.setProperty("--px", `${((dx / d) * 3 * k).toFixed(2)}px`);
      el.style.setProperty("--py", `${((dy / d) * 2.2 * k).toFixed(2)}px`);
    };
    arm();
    const opts = { passive: true } as const;
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "input"] as const;
    window.addEventListener("pointermove", look, opts);
    window.addEventListener("scroll", wake, opts);
    events.forEach((ev) => window.addEventListener(ev, wake, opts));
    return () => {
      clearTimeout(toBored);
      clearTimeout(toSleep);
      setBored(false);
      setAsleep(false);
      window.removeEventListener("pointermove", look);
      window.removeEventListener("scroll", wake);
      events.forEach((ev) => window.removeEventListener(ev, wake));
    };
  }, [track, mode]);

  const measured = mode === "happy" || mode === "dead" || (interactive && hover);
  const px = size === "fill" ? "100%" : size;
  return (
    <svg
      ref={svg}
      viewBox="-20 -20 280 270"
      preserveAspectRatio="xMidYMax meet"
      width={px}
      height={px}
      className={["pawtom", "cat-actor", className].filter(Boolean).join(" ")}
      data-state={measured ? "measured" : "superposed"}
      data-expr={expr || undefined}
      data-mode={mode}
      aria-hidden
      onPointerEnter={interactive ? () => setHover(true) : undefined}
      onPointerLeave={interactive ? () => setHover(false) : undefined}
    >
      <defs>
        {/* everything but the body: the tail's base stays hidden behind the haunch as it sways */}
        <mask id={`${id}nb`} maskUnits="userSpaceOnUse" x={-60} y={-60} width={360} height={360}>
          <rect x={-60} y={-60} width={360} height={360} fill="#fff" />
          <path d={FIG_BODY} fill="#000" />
        </mask>
      </defs>
      <g className="rig-lean">
        <g mask={`url(#${id}nb)`}>
          <g className="rig-tail">
            <PawtomTail />
          </g>
        </g>
        <g className="rig-body">
          <PawtomFigure detail="full" asleep={asleep && mode === "live"} noTail />
        </g>
        {interactive ? (
          <g className="rig-hit">
            <path d={FIG_BODY} />
            <path d={FIG_TAIL} fill="none" strokeWidth={FIG_TAIL_W + 8} />
          </g>
        ) : null}
      </g>
      {/* idle play: a butterfly to chase, and Zzz for the nap */}
      <g className="cat-fly">
        <path className="cat-wing cat-wing-l" d="M0 0C-4 -9 -12 -9 -11 -2C-12 4 -6 7 0 0Z" />
        <path className="cat-wing cat-wing-r" d="M0 0C4 -9 12 -9 11 -2C12 4 6 7 0 0Z" />
        <path className="cat-fly-body" d="M0 -4V5" />
      </g>
      <g className="cat-zzz">
        {[
          [166, 46, 1],
          [178, 34, 0.8],
          [188, 22, 0.65],
        ].map(([x, y, k], i) => (
          <path key={i} className="cat-z" d={`M${x} ${y}h${8 * k}l${-8 * k} ${9 * k}h${8 * k}`} />
        ))}
      </g>
      {/* sparkles for the happy scene */}
      <g className="cat-sparks">
        {[
          [58, 40],
          [186, 30],
          [204, 92],
          [34, 104],
        ].map(([x, y], i) => (
          <path key={i} className="cat-spark" d={`M${x} ${y - 9}L${x + 2.6} ${y - 2.6}L${x + 9} ${y}L${x + 2.6} ${y + 2.6}L${x} ${y + 9}L${x - 2.6} ${y + 2.6}L${x - 9} ${y}L${x - 2.6} ${y - 2.6}Z`} />
        ))}
      </g>
    </svg>
  );
}

/* ---------------- the small actions ---------------- */

type Q = (sel: string) => Element[];

function blink(q: Q) {
  gsap.to(q(".pt-eye-l, .pt-eye-open"), { scaleY: 0.08, transformOrigin: "50% 50%", duration: 0.08, yoyo: true, repeat: 1, ease: "power1.in" });
}
function twitch(q: Q, side: "l" | "r") {
  const origin = side === "l" ? "84 100" : "156 100";
  const dir = side === "l" ? 1 : -1;
  gsap.timeline()
    .to(q(`.pt-whisk-${side}`), { rotation: 7 * dir, svgOrigin: origin, duration: 0.09, ease: "power1.out" })
    .to(q(`.pt-whisk-${side}`), { rotation: -3 * dir, svgOrigin: origin, duration: 0.1 })
    .to(q(`.pt-whisk-${side}`), { rotation: 0, svgOrigin: origin, duration: 0.18, ease: "power1.out" });
}
function earFlick(q: Q, side: "l" | "r") {
  gsap.timeline()
    .to(q(`.pt-ear-${side}`), { scaleY: 0.55, scaleX: 0.85, transformOrigin: "50% 100%", duration: 0.08, ease: "power1.out" })
    .to(q(`.pt-ear-${side}`), { scaleY: 1, scaleX: 1, transformOrigin: "50% 100%", duration: 0.22, ease: "power2.out" });
}
function glance(el: SVGSVGElement) {
  const x = gsap.utils.random([-3, 3]);
  const state = { x: 0 };
  gsap.timeline()
    .to(state, { x, duration: 0.25, onUpdate: () => el.style.setProperty("--px", `${state.x}px`) })
    .to(state, { x: 0, duration: 0.3, delay: 0.7, onUpdate: () => el.style.setProperty("--px", `${state.x}px`) });
}
function tailFlick(q: Q) {
  gsap.fromTo(q(".rig-tail"), { rotation: 0, svgOrigin: "170 210" }, { rotation: 16, svgOrigin: "170 210", duration: 0.16, yoyo: true, repeat: 1, ease: "power2.out" });
}
/* ---------------- idle play (each returns its length in seconds) ---------------- */

type SetExpr = (e: string) => void;

/** A big friendly wave: happy eyes, a smile, the paw up beside the head, waggled a few times. */
function wave(q: Q, setExpr: SetExpr) {
  setExpr("wave");
  const o = { svgOrigin: "94 142" };
  gsap.timeline({ onComplete: () => setExpr("") })
    .fromTo(q(".pt-wave"), { rotation: 30, ...o }, { rotation: 0, ...o, duration: 0.35, ease: "back.out(2)" })
    .to(q(".pt-wave"), { rotation: -12, ...o, duration: 0.22, yoyo: true, repeat: 5, ease: "sine.inOut" })
    .to(q(".rig-lean"), { rotation: -2, svgOrigin: "120 217", duration: 0.5, yoyo: true, repeat: 1, ease: "sine.inOut" }, 0.2)
    .to(q(".pt-wave"), { rotation: 30, ...o, duration: 0.3, ease: "power2.in" });
  return 2.3;
}

/** A cheeky blep: happy eyes, tongue out, the head tipping side to side. */
function tease(q: Q, setExpr: SetExpr) {
  setExpr("tease");
  const o = { svgOrigin: "120 217" };
  gsap.timeline({ onComplete: () => setExpr("") })
    // the tongue is tiny at corner size, so the blep pokes out larger than the lick does
    .fromTo(q(".pt-tongue"), { scale: 0.4, transformOrigin: "50% 0%" }, { scale: 1.7, transformOrigin: "50% 0%", duration: 0.2, ease: "back.out(3)" })
    .to(q(".rig-lean"), { rotation: 5, ...o, duration: 0.3, ease: "sine.inOut" }, 0)
    .to(q(".rig-lean"), { rotation: -5, ...o, duration: 0.5, yoyo: true, repeat: 2, ease: "sine.inOut" })
    .to(q(".rig-lean"), { rotation: 0, ...o, duration: 0.3 })
    .to(q(".pt-ear-l, .pt-ear-r"), { scaleY: 0.7, transformOrigin: "50% 100%", duration: 0.1, yoyo: true, repeat: 3 }, 0.4);
  return 2.4;
}

/** A butterfly flutters in, circles the head, lands between the ears; the cat watches it, and swipes as it leaves. */
function butterfly(q: Q, setExpr: SetExpr, el: SVGSVGElement) {
  const fly = q(".cat-fly");
  const look = (x: number, y: number) => {
    el.style.setProperty("--px", `${x}px`);
    el.style.setProperty("--py", `${y}px`);
  };
  const flap = gsap.to(q(".cat-wing"), { scaleX: 0.25, transformOrigin: "50% 50%", duration: 0.09, yoyo: true, repeat: -1, ease: "sine.inOut" });
  const t = gsap.timeline({
    onComplete: () => {
      flap.kill();
      look(0, 0);
      setExpr("");
    },
  });
  t.set(fly, { opacity: 1, x: 262, y: 20, rotation: -20 })
    .to(fly, { x: 200, y: 58, rotation: -8, duration: 0.9, ease: "sine.inOut", onStart: () => look(3, -1) })
    .to(fly, { x: 150, y: 18, rotation: 10, duration: 0.8, ease: "sine.inOut", onStart: () => look(1.5, -2.2) })
    .to(fly, { x: 70, y: 30, rotation: -10, duration: 0.9, ease: "sine.inOut", onStart: () => look(-3, -1.6) })
    .to(fly, { x: 120, y: 30, rotation: 0, duration: 0.7, ease: "power1.inOut", onStart: () => look(0, -2.4) })
    // lands on the head: the wings slow, an ear twitches under it
    .add(() => flap.timeScale(0.3))
    .to(q(".pt-ear-r"), { scaleY: 0.6, transformOrigin: "50% 100%", duration: 0.08, yoyo: true, repeat: 3 }, "+=0.5")
    .add(() => {
      flap.timeScale(1);
      setExpr("bat");
    }, "+=0.6")
    .fromTo(q(".pt-wave"), { rotation: 34, svgOrigin: "94 142" }, { rotation: -6, svgOrigin: "94 142", duration: 0.22, ease: "power3.out" })
    .to(fly, { x: 250, y: -24, rotation: 25, duration: 1, ease: "power2.in", onStart: () => look(3, -2.4) }, "<0.05")
    .to(q(".pt-wave"), { rotation: 34, svgOrigin: "94 142", duration: 0.35, ease: "power2.in" }, "<0.4")
    .set(fly, { opacity: 0 });
  return t.duration();
}

/** A long stretch: up tall with a yawn, then settle. */
function stretch(q: Q, setExpr: SetExpr) {
  setExpr("yawn");
  gsap.timeline({ onComplete: () => setExpr("") })
    .to(q(".rig-body"), { scaleY: 1.07, scaleX: 0.97, svgOrigin: "120 217", duration: 0.6, ease: "sine.out" })
    .to(q(".pt-ear-l, .pt-ear-r"), { scaleY: 0.75, transformOrigin: "50% 100%", duration: 0.3 }, 0)
    .to(q(".rig-body"), { scaleY: 1, scaleX: 1, svgOrigin: "120 217", duration: 0.5, ease: "sine.inOut" }, 1.3)
    .to(q(".pt-ear-l, .pt-ear-r"), { scaleY: 1, transformOrigin: "50% 100%", duration: 0.3 }, 1.4);
  return 2;
}

/** Woken: ears up, a double blink. */
function startle(q: Q) {
  gsap.timeline()
    .to(q(".rig-lean"), { y: -5, duration: 0.12, ease: "power2.out" })
    .to(q(".rig-lean"), { y: 0, duration: 0.25, ease: "power2.in" });
  earFlick(q, "l");
  earFlick(q, "r");
}

function yawn(setExpr: (e: string) => void) {
  setExpr("yawn");
  gsap.delayedCall(1.3, () => setExpr(""));
}
function groomOnce(q: Q, setExpr: (e: string) => void) {
  setExpr("groom");
  const t = gsap.timeline({ onComplete: () => setExpr("") });
  // (a lick or two; returns its length for the idle play queue)
  t.fromTo(q(".pt-paw"), { y: 26, rotation: -10, svgOrigin: "95 150" }, { y: 0, rotation: 0, svgOrigin: "95 150", duration: 0.4, ease: "power2.out" })
    .add(lickCycle(q))
    .add(lickCycle(q))
    .add(lickCycle(q))
    .to(q(".pt-paw"), { y: 26, rotation: -10, svgOrigin: "95 150", duration: 0.35, ease: "power2.in" });
  return t.duration();
}
function lickCycle(q: Q) {
  return gsap
    .timeline()
    .fromTo(q(".pt-tongue"), { opacity: 0, scaleY: 0.3, transformOrigin: "50% 0%" }, { opacity: 1, scaleY: 1, transformOrigin: "50% 0%", duration: 0.16, ease: "power1.out" })
    .to(q(".pt-paw"), { y: -3, duration: 0.16, ease: "power1.out" }, "<")
    .to(q(".pt-tongue"), { opacity: 0, scaleY: 0.3, transformOrigin: "50% 0%", duration: 0.16, ease: "power1.in" })
    .to(q(".pt-paw"), { y: 0, duration: 0.16, ease: "power1.in" }, "<");
}
