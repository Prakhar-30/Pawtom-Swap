import { useId } from "react";
import "./art.css";
import {
  FIG_AXIS,
  FIG_BODY,
  FIG_EAR_IN_L,
  FIG_EAR_IN_R,
  FIG_EYE_L,
  FIG_EYE_R,
  FIG_LEG_L,
  FIG_LEG_R,
  FIG_MOUTH,
  FIG_NOSE,
  FIG_TAIL,
  FIG_TAIL_W,
  FIG_THIGH_L,
  FIG_THIGH_R,
  FIG_WHISKERS_L,
  FIG_WHISKERS_R,
  MARK_AXIS,
  MARK_EYE_L,
  MARK_EYE_R,
  MARK_HEAD,
  almond,
  lid,
} from "./geometry";

// Pawtom, the mascot. A cat split down its axis of symmetry: the left half is measured (solid, eye open), the
// right half is still a probability (drawn as level sets of its own outline, eye shut, tail curled into a
// question mark). Measuring fills the right half in and opens the eye. Colours come from the theme:
// currentColor / --ink for the body, --accent for everything still uncertain, --bg for carved detail.

export type PawtomState = "superposed" | "measured";

type Props = {
  /** Rendered size in px (square). ≤ 40 draws the head mark; ≤ 112 the simplified figure; larger, full detail. */
  size: number;
  state?: PawtomState;
  /** Accessible name. Without it the art is decorative (aria-hidden). */
  title?: string;
  className?: string;
};

export function Pawtom({ size, state = "superposed", title, className }: Props) {
  const tier = size <= 40 ? "mark" : size <= 112 ? "mid" : "full";
  const a11y = title ? { role: "img" as const, "aria-label": title } : { "aria-hidden": true as const };
  const cls = ["pawtom", className].filter(Boolean).join(" ");
  if (tier === "mark") {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" className={cls} data-state={state} {...a11y}>
        {title ? <title>{title}</title> : null}
        <PawtomMark />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 240 240" className={cls} data-state={state} {...a11y}>
      {title ? <title>{title}</title> : null}
      <PawtomFigure detail={tier} />
    </svg>
  );
}

/* ------------------------------------------------------------------------------------------------ mark */

export function PawtomMark() {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ink = "var(--ink, currentColor)";
  return (
    <g>
      <defs>
        <clipPath id={`${id}l`}>
          <rect x={0} y={0} width={MARK_AXIS} height={32} />
        </clipPath>
        <clipPath id={`${id}r`}>
          <rect x={MARK_AXIS} y={0} width={16} height={32} />
        </clipPath>
      </defs>
      {/* measured half */}
      <path d={MARK_HEAD} fill={ink} clipPath={`url(#${id}l)`} />
      {/* uncertain half: the accent tone */}
      <g clipPath={`url(#${id}r)`}>
        <path d={MARK_HEAD} fill="var(--accent)" />
        <path d={MARK_HEAD} fill={ink} className="pt-collapse" />
      </g>
      {/* eyes: open on the measured side, a lid on the other */}
      <path d={almond(MARK_EYE_L, 5.4, 4.6, 0.5)} fill="var(--bg)" />
      <g className="pt-lid">
        <path d={markLid(MARK_EYE_R)} fill="none" stroke="var(--bg)" strokeWidth={1.9} strokeLinecap="round" />
      </g>
      <path d={almond(MARK_EYE_R, 5.4, 4.6, -0.5)} fill="var(--bg)" className="pt-eye-open" />
    </g>
  );
}

function markLid([cx, cy]: readonly [number, number]) {
  return `M${cx - 2.6} ${cy - 0.4}C${cx - 1.3} ${cy + 1.8} ${cx + 1.3} ${cy + 1.8} ${cx + 2.6} ${cy - 0.4}`;
}

/* ---------------------------------------------------------------------------------------------- figure */

type Parts = "both" | "body" | "tail";

/** Union of the body and tail, stroked at `w` (both sides of the outline). `parts` draws one of them alone. */
function Union({ w, paint, parts = "both" }: { w: number; paint: string; parts?: Parts }) {
  if (w <= 0) return null;
  return (
    <g fill="none" stroke={paint} strokeLinejoin="round" strokeLinecap="round">
      {parts !== "tail" ? <path d={FIG_BODY} strokeWidth={w} /> : null}
      {parts !== "body" ? <path d={FIG_TAIL} strokeWidth={FIG_TAIL_W + w} /> : null}
    </g>
  );
}
function UnionFill({ paint, opacity, parts = "both" }: { paint: string; opacity?: number; parts?: Parts }) {
  return (
    <g fill={paint} stroke={paint} strokeLinecap="round" opacity={opacity}>
      {parts !== "tail" ? <path d={FIG_BODY} stroke="none" /> : null}
      {parts !== "body" ? <path d={FIG_TAIL} fill="none" strokeWidth={FIG_TAIL_W} /> : null}
    </g>
  );
}

/** A level set of the cat at distance d outside its outline, t thick. */
function OuterRing({ id, d, t, parts = "both" }: { id: string; d: number; t: number; parts?: Parts }) {
  return (
    <mask id={id} maskUnits="userSpaceOnUse" x={0} y={0} width={240} height={240}>
      <Union w={2 * d + t} paint="#fff" parts={parts} />
      <Union w={2 * d - t} paint="#000" parts={parts} />
      <UnionFill paint="#000" parts={parts} />
    </mask>
  );
}

/** The tail on its own, for the animated companion: drawn behind a tail-less figure so it can sway on its own pivot.
    Same treatment as the figure's right half: level sets while superposed, solid ink once measured. */
export function PawtomTail() {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rings = [
    { d: 0, t: 5, o: 1 },
    { d: 9, t: 1.6, o: 0.5 },
    { d: 18, t: 1.2, o: 0.22 },
  ];
  return (
    <g>
      <defs>
        {rings.map((r, i) => (
          <OuterRing key={i} id={`${id}t${i}`} d={r.d} t={r.t} parts="tail" />
        ))}
      </defs>
      <g className="pt-density">
        {rings.map((r, i) => (
          <rect key={i} className={`pt-ring pt-ring-${i}`} x={0} y={0} width={240} height={240} fill="var(--accent)" mask={`url(#${id}t${i})`} opacity={r.o} />
        ))}
        <UnionFill paint="var(--accent)" opacity={0.07} parts="tail" />
      </g>
      <g className="pt-collapse">
        <UnionFill paint="var(--ink, currentColor)" parts="tail" />
      </g>
    </g>
  );
}

export function PawtomFigure({
  detail = "full",
  mode = "split",
  asleep = false,
  noTail = false,
}: {
  detail?: "mid" | "full";
  /** split: half measured, half probability (the mascot). ghost: all probability, not here (404). */
  mode?: "split" | "ghost";
  /** Both eyes shut: the empty states, where nothing has happened yet. */
  asleep?: boolean;
  /** Leave the tail out (the companion draws it separately, to animate it). */
  noTail?: boolean;
}) {
  const parts: Parts = noTail ? "body" : "both";
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ghost = mode === "ghost";
  const full = detail === "full";
  const k = full ? 1 : 2; // stroke multiplier: the 64 px figure needs heavier lines to stay crisp
  const ink = "var(--ink, currentColor)";
  const L = `url(#${id}L)`;
  const R = `url(#${id}R)`;
  // Rings: the outline itself, then level sets loosening outward.
  const rings = full
    ? [
        { d: 0, t: 5, o: 1 },
        { d: 9, t: 1.6, o: 0.5 },
        { d: 18, t: 1.2, o: 0.22 },
      ]
    : [
        { d: 0, t: 9, o: 1 },
        { d: 14, t: 4, o: 0.45 },
      ];

  return (
    <g>
      <defs>
        <clipPath id={`${id}L`}>
          <rect x={0} y={0} width={FIG_AXIS} height={240} />
        </clipPath>
        <clipPath id={`${id}R`}>
          <rect x={ghost ? -40 : FIG_AXIS} y={-40} width={ghost ? 320 : 120} height={320} />
        </clipPath>
        <clipPath id={`${id}in`}>
          <path d={FIG_BODY} />
        </clipPath>
        <mask id={`${id}rim`} maskUnits="userSpaceOnUse" x={0} y={0} width={240} height={240}>
          <path d={FIG_BODY} fill="#fff" />
          <path d={FIG_BODY} fill="#000" transform="translate(5.5 -1)" />
        </mask>
        {rings.map((r, i) => (
          <OuterRing key={i} id={`${id}ring${i}`} d={r.d} t={r.t} parts={parts} />
        ))}
      </defs>

      {/* ground: a soft shadow, wider on the uncertain side */}
      <ellipse cx={124} cy={218.5} rx={70} ry={5} fill="var(--muted)" opacity={0.16} />

      {/* ---- uncertain half: level sets of the outline ---- */}
      <g clipPath={R}>
        <g className="pt-density">
          {rings.map((r, i) => (
            <rect
              key={i}
              className={`pt-ring pt-ring-${i}`}
              x={0}
              y={0}
              width={240}
              height={240}
              fill="var(--accent)"
              mask={`url(#${id}ring${i})`}
              opacity={r.o}
            />
          ))}
          {/* the inner level set: one contour inside the body */}
          <path
            d={FIG_BODY}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={(full ? 1.3 : 3.2) * 2}
            clipPath={`url(#${id}in)`}
            opacity={0}
          />
          <UnionFill paint="var(--accent)" opacity={0.07} parts={parts} />
          {full ? (
            <g fill="none" stroke="var(--accent-text, var(--accent))" strokeWidth={1.6} strokeLinecap="round" opacity={0.6}>
              <path d={FIG_LEG_R} />
              <path d={FIG_THIGH_R} />
              <path d={FIG_WHISKERS_R} className="pt-whisk-r" />
            </g>
          ) : null}
          <path d={FIG_EAR_IN_R} fill="var(--accent)" opacity={0.22} className="pt-ear-r" />
          {ghost ? <path d={FIG_EAR_IN_L} fill="var(--accent)" opacity={0.22} /> : null}
          {ghost && full ? (
            <g fill="none" stroke="var(--accent-text, var(--accent))" strokeWidth={1.6} strokeLinecap="round" opacity={0.6}>
              <path d={FIG_LEG_L} />
              <path d={FIG_THIGH_L} />
              <path d={FIG_WHISKERS_L} />
            </g>
          ) : null}
        </g>
        {/* the measured right half, revealed on collapse */}
        <g className="pt-collapse" display={ghost ? "none" : undefined}>
          <UnionFill paint={ink} parts={parts} />
          <path d={FIG_EAR_IN_R} fill="var(--bg)" opacity={0.2} className="pt-ear-r" />
          {full ? (
            <g fill="none" stroke="var(--bg)" strokeWidth={2.2} strokeLinecap="round" opacity={0.3}>
              <path d={FIG_LEG_R} />
              <path d={FIG_THIGH_R} />
            </g>
          ) : null}
          {full ? (
            <path d={FIG_WHISKERS_R} fill="none" stroke={ink} strokeWidth={1.6} strokeLinecap="round" className="pt-whisk-r" />
          ) : null}
        </g>
      </g>

      {/* ---- measured half ---- */}
      <g clipPath={L} display={ghost ? "none" : undefined} className="pt-solid">
        <path d={FIG_BODY} fill={ink} />
        <path d={FIG_EAR_IN_L} fill="var(--bg)" opacity={0.2} className="pt-ear-l" />
        {/* rim light: the body minus itself nudged inward, a crescent along the far flank */}
        <rect x={0} y={0} width={240} height={240} fill="var(--bg)" opacity={0.16} mask={`url(#${id}rim)`} />
        <g fill="none" stroke="var(--bg)" strokeWidth={2.2 * k} strokeLinecap="round" opacity={0.3}>
          <path d={FIG_LEG_L} />
          {full ? <path d={FIG_THIGH_L} /> : null}
        </g>
        {full ? <path d={FIG_WHISKERS_L} fill="none" stroke={ink} strokeWidth={1.6} strokeLinecap="round" className="pt-whisk-l" /> : null}
      </g>

      {/* ---- face, on top of both halves ---- */}
      {ghost || asleep ? (
        <path d={lid(FIG_EYE_L, 15)} fill="none" stroke={ghost ? "var(--accent-text, var(--accent))" : "var(--bg)"} strokeWidth={2.6 * k} strokeLinecap="round" />
      ) : (
        <g className="pt-eye-l">
          <Eye c={FIG_EYE_L} k={k} side="l" />
        </g>
      )}
      <g className="pt-lid">
        <path d={lid(FIG_EYE_R, 15)} fill="none" stroke="var(--accent-text, var(--accent))" strokeWidth={2.6 * k} strokeLinecap="round" />
      </g>
      <g className="pt-eye-open">
        <Eye c={FIG_EYE_R} k={k} side="r" />
      </g>
      <path d={FIG_NOSE} fill="var(--accent)" />
      {full ? (
        <>
          <path d={FIG_MOUTH} fill="none" stroke="var(--bg)" strokeWidth={1.6} strokeLinecap="round" clipPath={L} opacity={0.7} display={ghost ? "none" : undefined} className="pt-mouth" />
          <g clipPath={R} className="pt-mouth">
            <path d={FIG_MOUTH} fill="none" stroke="var(--accent-text, var(--accent))" strokeWidth={1.6} strokeLinecap="round" className="pt-density" />
            <path d={FIG_MOUTH} fill="none" stroke="var(--bg)" strokeWidth={1.6} strokeLinecap="round" className="pt-collapse" opacity={0.7} />
          </g>
        </>
      ) : null}
      {full && !ghost ? <Expressions /> : null}
      {/* the seam */}
      <line x1={FIG_AXIS} x2={FIG_AXIS} y1={20} y2={226} stroke="var(--accent)" strokeWidth={k} strokeDasharray={`${2 * k} ${4 * k}`} className="pt-density" opacity={0} />
    </g>
  );
}

function Eye({ c, k, side }: { c: readonly [number, number]; k: number; side: "l" | "r" }) {
  const tilt = side === "l" ? 1.6 : -1.6;
  const w = 15 + (k - 1) * 2;
  const h = 11 + (k - 1) * 2;
  return (
    <g>
      <path d={almond(c, w, h, tilt)} fill="var(--pt-eye, var(--accent))" />
      <path
        className="pt-pupil"
        d={`M${c[0]} ${c[1] - h * 0.38}C${c[0] + 1.9 * k} ${c[1] - 1} ${c[0] + 1.9 * k} ${c[1] + 1} ${c[0]} ${c[1] + h * 0.38}C${c[0] - 1.9 * k} ${c[1] + 1} ${c[0] - 1.9 * k} ${c[1] - 1} ${c[0]} ${c[1] - h * 0.38}Z`}
        fill="var(--ink, currentColor)"
      />
    </g>
  );
}

/* ------------------------------------------------------------------------------------------- expressions */

/** Extra parts for acting, hidden until a pose shows them (art.css, by the root's data-expr): closed, happy and dead
    eyes, a smile, a yawning mouth, a tongue, and a raised forepaw for grooming. Strokes on the measured (left) half
    are drawn in the background colour; on the right they follow the half (accent while superposed, then background). */
function Expressions() {
  const [lx, ly] = FIG_EYE_L;
  const [rx, ry] = FIG_EYE_R;
  const arc = (x: number, y: number) => `M${x - 7} ${y + 2.5}C${x - 4} ${y - 5} ${x + 4} ${y - 5} ${x + 7} ${y + 2.5}`;
  const cross = (x: number, y: number) => `M${x - 5.5} ${y - 5.5}L${x + 5.5} ${y + 5.5}M${x + 5.5} ${y - 5.5}L${x - 5.5} ${y + 5.5}`;
  return (
    <g className="pt-expr" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {/* eyes */}
      <g className="pt-eyes-closed" strokeWidth={2.6}>
        <path d={lid(FIG_EYE_L, 15)} stroke="var(--bg)" />
        <path d={lid(FIG_EYE_R, 15)} className="pt-rface" />
      </g>
      <g className="pt-eyes-happy" strokeWidth={3}>
        <path d={arc(lx, ly)} stroke="var(--bg)" />
        <path d={arc(rx, ry)} className="pt-rface" />
      </g>
      <g className="pt-eyes-dead" strokeWidth={3}>
        <path d={cross(lx, ly)} stroke="var(--bg)" />
        <path d={cross(rx, ry)} className="pt-rface" />
      </g>
      {/* mouths */}
      <path className="pt-smile" d="M111 101.5C113.5 106.5 118 106.5 120 102.5C122 106.5 126.5 106.5 129 101.5" strokeWidth={2} stroke="var(--bg)" />
      <g className="pt-mouth-open">
        <ellipse cx={120} cy={108} rx={8} ry={10} fill="var(--cat-mouth)" stroke="none" />
        <ellipse cx={120} cy={113.5} rx={5.6} ry={4} fill="var(--cat-tongue)" stroke="none" />
      </g>
      <path className="pt-tongue" d="M115.6 102C115.4 112 124.6 113 124.4 102Z" fill="var(--cat-tongue)" stroke="var(--cat-mouth)" strokeWidth={1.2} />
      {/* the waving forepaw: raised out beside the head (idle play: a wave, or a bat at the butterfly) */}
      <g className="pt-wave">
        <path d="M96 146C86 128 72 108 64 93" stroke="var(--ink, currentColor)" strokeWidth={13} />
        <ellipse cx={62} cy={85} rx={10} ry={9} fill="var(--ink, currentColor)" stroke="var(--bg)" strokeWidth={2} />
        <path d="M56.5 80.5l-1.4-3M62 78.6v-3.4M67.5 80.5l1.4-3" stroke="var(--bg)" strokeWidth={1.5} opacity={0.65} />
      </g>
      {/* the raised forepaw (left, the measured side), outlined so it reads against the dark face */}
      <g className="pt-paw">
        {/* the arm is ink on the ink body; only the paw, where it crosses the face, gets an outline */}
        <path d="M95 150C96 134 101 122 107 114" stroke="var(--ink, currentColor)" strokeWidth={13} />
        <ellipse cx={108.5} cy={108.5} rx={10} ry={8.5} fill="var(--ink, currentColor)" stroke="var(--bg)" strokeWidth={2} />
        <path d="M104 103.5v3M108.6 102.6v3.6M113 104v3" stroke="var(--bg)" strokeWidth={1.5} opacity={0.65} />
      </g>
    </g>
  );
}
