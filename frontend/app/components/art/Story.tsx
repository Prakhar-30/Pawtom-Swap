import { useId, useMemo, type ReactNode } from "react";
import "./art.css";
import { gaussPath, normal, rng, smooth } from "./geometry";
import { PawtomFigure, PawtomMark, type PawtomState } from "./Pawtom";

// Three story beats on one 480 × 320 sheet system. Shared rules:
//   strokes: 2.5 key curve · 1.5 secondary · 1 hairline guide (dashed 2 4)
//   colour:  --ink structure · --accent the measurement and the charge · --lp liquidity · --muted guides
//            --surface the dead zone slab
//   the price at the start of the measured block is always marked by Pawtom's head, sitting under the axis.
// state: "idle" (before the beat is reached) or "active" (the beat is on screen). Static in reduced motion.

export type BeatState = "idle" | "active";
type BeatProps = { size: number; state?: BeatState; title?: string; className?: string };

const W = 480;
const H = 320;

function Frame({ size, state, title, className, children }: BeatProps & { children: ReactNode }) {
  const a11y = title ? { role: "img" as const, "aria-label": title } : { "aria-hidden": true as const };
  return (
    <svg
      width={size}
      height={(size * H) / W}
      viewBox={`0 0 ${W} ${H}`}
      className={["pt-art", className].filter(Boolean).join(" ")}
      data-state={state ?? "active"}
      fontFamily="inherit"
      {...a11y}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

/** Block-start marker: Pawtom's head, centred on x, its crown touching the axis from below. */
function MuMark({ x, y, s = 26, state = "measured" }: { x: number; y: number; s?: number; state?: PawtomState }) {
  return (
    <svg x={x - s / 2} y={y} width={s} height={s} viewBox="0 0 32 32" aria-hidden className="pawtom" data-state={state} overflow="visible">
      <PawtomMark />
    </svg>
  );
}

const label = { fontSize: 13, fill: "var(--muted)" } as const;
const math = { fontSize: 15, fontStyle: "italic", fill: "var(--ink, currentColor)" } as const;

/* ============================================================================ Measurement (Schrödinger) */

export function BeatMeasurement(props: BeatProps) {
  const state = props.state ?? "active";
  const xm = 196; // the instant of measurement
  const yMu = 128;
  const x1 = 448;
  const floor = 276;

  const { fan, cone1, cone2, price } = useMemo(() => {
    const r = rng(7);
    const step = 8;
    // Before the measurement: possible histories, walked backwards from the point they all agree on.
    const fan = Array.from({ length: 9 }, () => {
      const pts: [number, number][] = [[xm, yMu]];
      let y = yMu;
      for (let x = xm - step; x >= 30; x -= step) {
        y += normal(r) * 6.2;
        pts.push([x, y]);
      }
      return smooth(pts);
    });
    // The envelope of those histories: ±1 and ±2 standard deviations, √ in time.
    const env = (k: number) => {
      const up: [number, number][] = [];
      const dn: [number, number][] = [];
      for (let x = xm; x >= 30; x -= 4) {
        const s = 6.2 * Math.sqrt((xm - x) / step) * k;
        up.push([x, yMu - s]);
        dn.unshift([x, yMu + s]);
      }
      return smooth(up) + "L" + smooth(dn).slice(1) + "Z";
    };
    // After: the price keeps moving; the reference does not.
    const pr: [number, number][] = [[xm, yMu]];
    let y = yMu;
    for (let x = xm + 8; x <= x1; x += 8) {
      y += normal(r) * 4.2 - (y - yMu) * 0.06;
      pr.push([x, y]);
    }
    return { fan, cone1: env(1), cone2: env(2), price: smooth(pr) };
  }, []);

  const fid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <Frame {...props} state={state}>
      <defs>
        {/* the past fades out: histories further back are less and less certain to have mattered */}
        <linearGradient id={`${fid}g`} x1={30} x2={xm} y1={0} y2={0} gradientUnits="userSpaceOnUse">
          <stop offset={0} stopColor="#fff" stopOpacity={0} />
          <stop offset={0.45} stopColor="#fff" stopOpacity={1} />
        </linearGradient>
        <mask id={`${fid}m`} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
          <rect x={0} y={0} width={W} height={H} fill={`url(#${fid}g)`} />
        </mask>
      </defs>
      {/* time floor */}
      <line x1={24} x2={456} y1={floor} y2={floor} stroke="var(--muted)" strokeWidth={1.5} opacity={0.5} />

      {/* before: the superposition of histories */}
      <g mask={`url(#${fid}m)`}>
      <path d={cone2} fill="var(--accent)" opacity={0.07} />
      <path d={cone1} fill="var(--accent)" opacity={0.09} />
      <g fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeLinecap="round" className="pt-out" opacity={0.55}>
        {fan.map((d, i) => (
          <path key={i} d={d} opacity={0.35 + (i % 3) * 0.2} />
        ))}
      </g>
      <g fill="none" stroke="var(--accent)" strokeWidth={1} strokeLinecap="round" className="pt-in" opacity={0.28}>
        {fan.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      </g>

      {/* the observer and the line of sight */}
      <line x1={xm} x2={xm} y1={yMu + 16} y2={floor - 66} stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 4" />
      <svg x={xm - 44} y={floor - 81} width={88} height={88} viewBox="0 0 240 240" overflow="visible" aria-hidden className="pawtom" data-state={state === "active" ? "measured" : "superposed"}>
        <PawtomFigure detail="mid" />
      </svg>

      {/* after: the block's start price is fixed, the price wanders from it */}
      <g className="pt-draw">
        <line x1={xm} x2={x1} y1={yMu} y2={yMu} stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />
      </g>
      <path d={price} fill="none" stroke="var(--ink, currentColor)" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="pt-in pt-stagger-2" />
      <text x={x1 + 10} y={yMu + 5} {...math} fill="var(--accent-text, var(--accent))" className="pt-in pt-stagger-1">
        block start
      </text>

      {/* block bracket */}
      <g className="pt-in pt-stagger-3" stroke="var(--muted)" strokeWidth={1} fill="none">
        <path d={`M${xm} ${floor + 10}v8M${x1} ${floor + 10}v8M${xm} ${floor + 14}H${x1}`} />
      </g>
      <text x={(xm + x1) / 2} y={floor + 34} textAnchor="middle" {...label} className="pt-in pt-stagger-3">
        one block
      </text>

      {/* the measurement: a reticle on the point every history agrees on */}
      <circle cx={xm} cy={yMu} r={11} fill="var(--bg)" stroke="var(--ink, currentColor)" strokeWidth={2} />
      <path d={`M${xm} ${yMu - 17}v4M${xm} ${yMu + 13}v4M${xm - 17} ${yMu}h4M${xm + 13} ${yMu}h4`} stroke="var(--ink, currentColor)" strokeWidth={2} strokeLinecap="round" />
      <circle cx={xm} cy={yMu} r={4.5} fill="var(--accent)" />
    </Frame>
  );
}

/* ============================================================================ Uncertainty (Heisenberg) */

export function BeatUncertainty(props: BeatProps) {
  const state = props.state ?? "active";
  const mu = 240;
  const axis = 232;
  const w = 66; // packet width, px
  const z = 40; // dead zone half-width, px (≈ 0.6 w, the ETH/USDC defaults)
  const amp = 132;
  const x0 = 28;
  const x1 = 452;

  const bell = gaussPath(mu, axis, amp, w, x0, x1, 120);
  const band = (k: number) => gaussPath(mu, axis, amp, w, mu - k * w, mu + k * w, 60) + `L${mu + k * w} ${axis}L${mu - k * w} ${axis}Z`;
  const narrow = gaussPath(mu, axis, amp * Math.SQRT2, w / Math.SQRT2, x0 + 60, x1 - 60, 120);
  const yAt = (dx: number) => axis - amp * Math.exp(-(dx * dx) / (2 * w * w));
  const dim = 284;

  return (
    <Frame {...props} state={state}>
      {/* dead zone */}
      <rect x={mu - z} y={34} width={2 * z} height={axis - 34} fill="var(--surface)" />
      <path d={`M${mu - z} 34V${axis}M${mu + z} 34V${axis}`} stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 4" />
      <text x={mu} y={24} textAnchor="middle" {...label}>
        dead zone
      </text>

      {/* the packet: its width follows the pool's volatility */}
      <path d={narrow} fill="none" stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 4" opacity={0.7} />

      {/* the packet: shaded by standard deviation, it diffuses from narrow to w on activation */}
      <g className="pt-spread" style={{ transformOrigin: `${mu}px ${axis}px` }}>
        <path d={band(2)} fill="var(--accent)" opacity={0.1} />
        <path d={band(1)} fill="var(--accent)" opacity={0.16} />
        <path d={bell} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" />
      </g>

      {/* ±w guides */}
      <g className="pt-in pt-stagger-2" stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 4">
        <path d={`M${mu - w} ${axis}V${yAt(w)}M${mu + w} ${axis}V${yAt(w)}`} />
      </g>

      {/* axis */}
      <line x1={x0 - 8} x2={x1 + 8} y1={axis} y2={axis} stroke="var(--ink, currentColor)" strokeWidth={1.5} />
      <text x={x1 + 8} y={axis - 10} textAnchor="end" {...label}>
        price
      </text>
      <MuMark x={mu} y={axis + 6} />

      {/* dimensions */}
      <g stroke="var(--ink, currentColor)" strokeWidth={1} fill="none" className="pt-in pt-stagger-3">
        <path d={`M${mu - z} ${dim}H${mu + w}M${mu + w} ${dim - 5}v10M${mu - z} ${dim - 5}v10M${mu} ${dim - 8}v16`} />
      </g>
      <text x={mu + w + 8} y={dim + 5} {...math} className="pt-in pt-stagger-3">
        w = k·σ
      </text>
      <text x={mu - z - 8} y={dim + 5} textAnchor="end" {...math} className="pt-in pt-stagger-3">
        z
      </text>
    </Frame>
  );
}

/* ============================================================================ Payment to LPs (Uniswap v4) */

export function BeatPayment(props: BeatProps) {
  const state = props.state ?? "active";
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const mu = 156;
  const axis = 156;
  const w = 58;
  const z = 34;
  const xEnd = 410;
  const top = 64; // K = 1 here
  const x0 = 28;
  const x1 = 452;

  const K = (dx: number) => (dx <= z ? 0 : 1 - Math.exp(-((dx - z) ** 2) / (2 * w * w)));
  const kPts: [number, number][] = [];
  for (let x = mu + z; x <= xEnd + 0.01; x += 4) kPts.push([x, axis - (axis - top) * K(x - mu)]);
  const kCurve = smooth(kPts);
  const kArea = kCurve + `L${xEnd} ${axis}L${mu + z} ${axis}Z`;
  const kTail: [number, number][] = [];
  for (let x = xEnd; x <= x1; x += 4) kTail.push([x, axis - (axis - top) * K(x - mu)]);

  // Liquidity positions: [lower, upper] in px. Those containing the post-swap price are in range.
  const positions: [number, number][] = [
    [60, 250],
    [120, 330],
    [300, 446],
    [200, 400],
    [356, 440],
    [90, 200],
  ];
  const row0 = 214;
  const rowH = 15;
  const flowY = row0 + 2 * rowH; // top of the first in-range position

  return (
    <Frame {...props} state={state}>
      <defs>
        <clipPath id={`${id}k`}>
          <rect x={mu + z} y={0} width={xEnd - mu - z} height={axis} />
        </clipPath>
      </defs>

      {/* dead zone */}
      <rect x={mu - z} y={34} width={2 * z} height={axis - 34} fill="var(--surface)" />
      <path d={`M${mu - z} 34V${axis}M${mu + z} 34V${axis}`} stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 4" />
      <text x={mu} y={24} textAnchor="middle" {...label}>
        dead zone
      </text>

      {/* the charge kernel: rises with distance past the dead zone, toward the cap */}
      <line x1={mu + z} x2={x1} y1={top} y2={top} stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 4" />
      <text x={x1} y={top - 8} textAnchor="end" {...label}>
        cap
      </text>
      <path d={smooth(kTail)} fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="2 4" opacity={0.6} />
      <g className="pt-in pt-stagger-1">
        <path d={kArea} fill="var(--accent)" opacity={0.2} />
        <path d={kCurve} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />
      </g>
      <text x={xEnd - 48} y={axis - 12} textAnchor="end" fontSize={13} fill="var(--accent-text, var(--accent))" className="pt-in pt-stagger-2">
        charge
      </text>

      {/* the swap: block start → xEnd along the axis */}
      <line x1={x0 - 8} x2={x1 + 8} y1={axis} y2={axis} stroke="var(--ink, currentColor)" strokeWidth={1.5} />
      <g className="pt-draw">
        <path d={`M${mu} ${axis - 0}H${xEnd - 10}`} stroke="var(--ink, currentColor)" strokeWidth={4} strokeLinecap="round" />
      </g>
      <path d={`M${xEnd + 2} ${axis}l-13 -7.5v15Z`} fill="var(--ink, currentColor)" className="pt-in pt-stagger-1" />
      <MuMark x={mu} y={axis + 6} />

      {/* post-swap price */}
      <line x1={xEnd} x2={xEnd} y1={axis + 8} y2={row0 + positions.length * rowH + 4} stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 4" />

      {/* donation: from the charge into in-range liquidity, inside the same swap */}
      <path
        d={`M${xEnd - 34} ${axis - 34}C${xEnd - 34} ${axis + 20} ${xEnd - 30} ${flowY - 30} ${xEnd - 30} ${flowY - 13}`}
        fill="none"
        stroke="var(--lp)"
        strokeWidth={3.2}
        strokeLinecap="round"
        strokeDasharray="0 7.5"
        className="pt-in pt-stagger-2"
      />
      <path d={`M${xEnd - 37} ${flowY - 11}h14l-7 9Z`} fill="var(--lp)" className="pt-in pt-stagger-2" />

      {/* liquidity positions */}
      {positions.map(([a, b], i) => {
        const live = a <= xEnd && xEnd <= b;
        const y = row0 + i * rowH;
        return (
          <g key={i}>
            <rect x={a} y={y} width={b - a} height={8} rx={4} fill="none" stroke="var(--muted)" strokeWidth={1} opacity={0.6} />
            {live ? <rect x={a} y={y} width={b - a} height={8} rx={4} fill="var(--lp)" className="pt-in pt-stagger-3" /> : null}
          </g>
        );
      })}
      <text x={x0} y={row0 + positions.length * rowH + 22} {...label}>
        liquidity positions
      </text>
      <text x={xEnd + 6} y={row0 + positions.length * rowH + 22} textAnchor="end" fontSize={13} fill="var(--lp)" className="pt-in pt-stagger-3">
        in range: paid in the same swap
      </text>
    </Frame>
  );
}
