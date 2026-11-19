import "./art.css";
import { PawtomFigure, type PawtomState } from "./Pawtom";

// Mascot scenes: the empty state and the 404. Both reuse the mascot figure; nothing here is redrawn.

type A11y = { title?: string; className?: string };
const a11yOf = (title?: string) =>
  title ? { role: "img" as const, "aria-label": title } : { "aria-hidden": true as const };

/**
 * Empty state: Pawtom, still superposed, sitting on an unmeasured survey: level sets of the floor around it.
 * Square-ish, 240 × 200. Works from 64 px (contours drop away) up to ~240 px.
 */
export function PawtomEmpty({ size, state = "superposed", title, className }: { size: number; state?: PawtomState } & A11y) {
  const small = size < 120;
  return (
    <svg
      width={size}
      height={(size * 204) / 240}
      viewBox="0 0 240 204"
      className={["pawtom", className].filter(Boolean).join(" ")}
      data-state={state}
      {...a11yOf(title)}
    >
      {title ? <title>{title}</title> : null}
      {/* floor contours: an empty density, rings loosening outward */}
      <g fill="none" stroke="var(--muted)" strokeWidth={small ? 2.6 : 1.25}>
        {(small ? [1] : [1, 2, 3]).map((i) => (
          <ellipse key={i} cx={122} cy={177.5} rx={50 + i * 20} ry={6 + i * 4.5} opacity={0.5 - (i - 1) * 0.15} />
        ))}
      </g>
      <svg x={36} y={26} width={168} height={168} viewBox="0 0 240 240" overflow="visible">
        <PawtomFigure detail={small ? "mid" : "full"} />
      </svg>
    </svg>
  );
}

/**
 * 404: "4 · 4" with Pawtom as the zero, entirely unmeasured: only level sets, both eyes shut.
 * 480 × 240. The page is not here, and neither, quite, is the cat.
 */
export function PawtomNotFound({ size, title, className }: { size: number } & A11y) {
  // A geometric 4: a diagonal, a crossbar and a stem, one stroke weight, square ends to match the grotesk.
  const four = (x: number) => `M${x + 58} 196V44L${x} 152H${x + 84}`;
  return (
    <svg
      width={size}
      height={size / 2}
      viewBox="0 0 480 240"
      className={["pawtom", className].filter(Boolean).join(" ")}
      data-state="superposed"
      {...a11yOf(title)}
    >
      {title ? <title>{title}</title> : null}
      <g fill="none" stroke="var(--ink, currentColor)" strokeWidth={20} strokeLinecap="butt" strokeLinejoin="miter">
        <path d={four(40)} />
        <path d={four(362)} />
      </g>
      <svg x={124} y={10} width={230} height={230} viewBox="0 0 240 240" overflow="visible">
        <PawtomFigure detail="full" mode="ghost" />
      </svg>
    </svg>
  );
}
