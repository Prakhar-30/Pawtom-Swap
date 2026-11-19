import { useEffect, useRef, useState } from "react";
import "./art.css";
import "./motion.css";
import { PawtomFigure, type PawtomState } from "./Pawtom";

// Pawtom with motion. The figure is the same drawing as everywhere else; this adds what it does:
//   idle     enters once (the solid half settles, the rings draw outward, the eye opens), takes one breath and
//            blinks, then holds still: every automatic loop ends within five seconds.
//   pending  the rings ripple outward while a transaction waits (a loading indicator, so it runs until done).
//   happy    the rings collapse into solid ink with a spring: measured, done.
//   error    a short head shake with the eye narrowed.
//   asleep   both eyes shut, one slow breath (the empty states).
// With `track`, the pupils follow the pointer by a few units; with `measureOnHover`, pointing at the cat measures it.
// Everything is transform and opacity. Under reduced motion it is a still drawing in the right pose.

export type PawtomMood = "idle" | "pending" | "happy" | "error" | "asleep";

type Props = {
  size: number;
  mood?: PawtomMood;
  /** Start the entrance only once the cat is on screen (for figures below the fold). */
  enterOnView?: boolean;
  /** Pupils follow the pointer. */
  track?: boolean;
  /** Pointing at the cat measures it, letting go returns it to superposed. */
  measureOnHover?: boolean;
  /** Force a pose; otherwise happy is measured and everything else superposed. */
  state?: PawtomState;
  detail?: "mid" | "full";
  className?: string;
  title?: string;
};

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function PawtomLive({ size, mood = "idle", enterOnView, track, measureOnHover, state, detail, className, title }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const [entered, setEntered] = useState(!enterOnView);
  const [hover, setHover] = useState(false);

  // Enter when on screen.
  useEffect(() => {
    if (entered || !ref.current) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setEntered(true), { threshold: 0.4 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [entered]);

  // Pupils follow the pointer: a unit vector toward it, scaled to at most 3 units of the 240 drawing.
  useEffect(() => {
    const el = ref.current;
    if (!track || !el || reduced()) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width * 0.42);
        const dy = e.clientY - (r.top + r.height * 0.55);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 240);
        el.style.setProperty("--px", `${((dx / d) * 3 * k).toFixed(2)}px`);
        el.style.setProperty("--py", `${((dy / d) * 2.2 * k).toFixed(2)}px`);
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, [track]);

  const pose: PawtomState = state ?? (mood === "happy" || hover ? "measured" : "superposed");
  const a11y = title ? { role: "img" as const, "aria-label": title } : { "aria-hidden": true as const };
  const hoverProps = measureOnHover
    ? { onPointerEnter: () => setHover(true), onPointerLeave: () => setHover(false) }
    : {};

  return (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 240 240"
      className={["pawtom", "pt-live", className].filter(Boolean).join(" ")}
      data-state={pose}
      data-mood={mood}
      data-entered={entered || undefined}
      {...a11y}
      {...hoverProps}
    >
      {title ? <title>{title}</title> : null}
      <g className="pt-breathe">
        <PawtomFigure detail={detail ?? (size <= 112 ? "mid" : "full")} asleep={mood === "asleep"} />
      </g>
    </svg>
  );
}
