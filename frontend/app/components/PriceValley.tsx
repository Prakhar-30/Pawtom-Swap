import "../styles/valley.css";

import { useCallback, useId, useRef } from "react";
import type { PoolSnapshot } from "../lib/chain";
import { BPS, chargeRate, kernel } from "../lib/pawtom-math";

// The price valley: what a swap costs, as a landscape a trader can read at a glance.
//   - The floor is μ, the price the hook last measured. Around it, a flat free zone (the dead zone).
//   - The walls are the extra charge: how much of a swap goes to LPs if the price is pushed out there. They rise
//     with distance and level off at the cap.
//   - Your trade moves the price from "now" to your handle. Climbing the wall is charged (green: paid to LPs);
//     walking back down toward μ is free. The charge is the average wall height along the climb.
// The geometry is the hook's own kernel (MECHANISM.md §3): height(p) = cap · K(|p − μ| − z), with the same w, z, cap.

export type ValleyParams = Pick<PoolSnapshot, "u" | "mu" | "w" | "z" | "cap" | "interval" | "lastCollapse">;

type Props = {
  params: ValleyParams;
  now: number;
  /** The trade: where it moves the price, in bps from the current price. */
  move: number;
  onMove: (bps: number) => void;
  width: number;
  height: number;
  /** Preview a re-measure, 0 → 1: μ moves to the current price (what the next swap does once the window is due). */
  remeasure?: number;
};

const PAD = { l: 16, r: 16, t: 40, b: 56 };
/** bps → percent with 2 to 3 decimals, as traders read it (4.5 bps → 0.045%). */
const pct = (bps: number, sign = false) => {
  const v = (bps / 100).toFixed(3).replace(/0$/, "");
  return `${sign && bps > 0 ? "+" : ""}${v}%`;
};

export function PriceValley({ params, now, move, onMove, width, height, remeasure = 0 }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const due = now - params.lastCollapse >= params.interval;
  // A due window re-measures μ at the current price before the next swap is charged; the preview shows the same.
  const { w, z, cap } = params;
  const mu = due ? params.u : params.mu + (params.u - params.mu) * remeasure;
  const remeasured = due || remeasure > 0.5;
  
  const nowBps = (params.u - mu) / BPS; // where the price is, relative to μ
  const targetBps = nowBps + move;
  // The view spans where the charge builds: the free zone plus a few widths (the wall is ~flat at the cap beyond
  // z + 4w), widened only if the price or your trade goes further.
  const shape = (z + 4.5 * w) / BPS;
  const reach = Math.max(10, Math.ceil(Math.max(shape, Math.abs(nowBps) + 2, Math.abs(targetBps) + 2) / 5) * 5);
  const iw = Math.max(1, width - PAD.l - PAD.r);
  const ih = Math.max(1, height - PAD.t - PAD.b);
  const x = (bps: number) => PAD.l + ((bps + reach) / (2 * reach)) * iw;
  const bpsAt = (px: number) => ((px - PAD.l) / iw) * 2 * reach - reach;
  const h = (bps: number) => cap * kernel(Math.abs(bps * BPS) - z, w); // wall height, as a rate
  const y = (rate: number) => PAD.t + ih - (rate / cap) * ih;

  // The wall, sampled finely; the floor is exactly flat inside ±z.
  const N = 160;
  const pts: string[] = [];
  for (let i = 0; i <= N; i++) {
    const b = -reach + (2 * reach * i) / N;
    pts.push(`${x(b).toFixed(1)},${y(h(b)).toFixed(1)}`);
  }
  const wall = `M${pts.join("L")}`;
  const wallFill = `${wall}L${x(reach).toFixed(1)},${(PAD.t + ih).toFixed(1)}L${x(-reach).toFixed(1)},${(PAD.t + ih).toFixed(1)}Z`;

  // The trade's path along the wall: uphill steps (away from μ) are charged, downhill steps are free.
  const lo = Math.min(nowBps, targetBps);
  const hi = Math.max(nowBps, targetBps);
  const seg = (a: number, b: number) => {
    if (b - a < 0.05) return "";
    const n = Math.max(2, Math.ceil(((b - a) / (2 * reach)) * N));
    const p: string[] = [];
    for (let i = 0; i <= n; i++) {
      const v = a + ((b - a) * i) / n;
      p.push(`${x(v).toFixed(1)},${y(h(v)).toFixed(1)}`);
    }
    return `M${p.join("L")}`;
  };
  const area = (a: number, b: number) => {
    const s = seg(a, b);
    return s ? `${s}L${x(b).toFixed(1)},${(PAD.t + ih).toFixed(1)}L${x(a).toFixed(1)},${(PAD.t + ih).toFixed(1)}Z` : "";
  };
  // Away from μ means |p − μ| grows: the part of [lo, hi] on the far side of μ from where it starts.
  const awayA = targetBps >= nowBps ? Math.max(lo, 0) : lo;
  const awayB = targetBps >= nowBps ? hi : Math.min(hi, 0);
  const towardA = targetBps >= nowBps ? lo : Math.max(lo, 0);
  const towardB = targetBps >= nowBps ? Math.min(hi, 0) : hi;
  const charged = awayB > awayA ? area(awayA, awayB) : "";
  const chargedLine = awayB > awayA ? seg(awayA, awayB) : "";
  const freeLine = towardB > towardA ? seg(towardA, towardB) : "";

  const rate = chargeRate(params.u, params.u + move * BPS, mu, w, z, cap);
  const zBps = z / BPS;

  const setFromClient = useCallback(
    (clientX: number) => {
      const r = svgRef.current?.getBoundingClientRect();
      if (!r) return;
      const b = bpsAt(((clientX - r.left) / r.width) * width);
      onMove(Math.round((Math.max(-reach, Math.min(reach, b)) - nowBps) * 2) / 2);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, reach, nowBps, onMove],
  );

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setFromClient(e.clientX);
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.buttons & 1) setFromClient(e.clientX);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const lim = (v: number) => Math.max(-reach - nowBps, Math.min(reach - nowBps, v));
    if (e.key === "ArrowRight" || e.key === "ArrowUp") onMove(lim(move + step));
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onMove(lim(move - step));
    else if (e.key === "Home") onMove(lim(-reach - nowBps));
    else if (e.key === "End") onMove(lim(reach - nowBps));
    else return;
    e.preventDefault();
  };

  if (width < 40 || height < 40) return null;
  // Ticks: the free zone's edges and the ends of the view.
  const ticks = [-reach, -zBps, 0, zBps, reach];
  const narrow = width < 560;
  const tx = x(targetBps);
  const ty = y(h(targetBps));
  const nx = x(nowBps);
  const ny = y(h(nowBps));
  const floorY = PAD.t + ih;

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="valley"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      aria-labelledby={`${id}t`}
    >
      {/* one string child: React treats <title> specially and would re-render the page on a split one */}
      <title id={`${id}t`}>{`The charge as a valley around the measured price. Your trade moves the price ${pct(move, true)}; it pays ${pct(rate / BPS)} extra to LPs.`}</title>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--lp)" stopOpacity="0.32" />
          <stop offset="1" stopColor="var(--lp)" stopOpacity="0.06" />
        </linearGradient>
      </defs>

      {/* the free zone: the flat floor around μ */}
      <rect x={x(-zBps)} y={PAD.t} width={Math.max(0, x(zBps) - x(-zBps))} height={ih} className="v-free" />
      <text x={x(0)} y={PAD.t - 12} textAnchor="middle" className="v-label v-free-label">
        Free zone ±{zBps.toFixed(1)} bps
      </text>
      {/* the cap */}
      <line x1={PAD.l} x2={PAD.l + iw} y1={y(cap)} y2={y(cap)} className="v-cap" />
      {/* On a narrow chart this label runs into the free zone's above the floor, and under its line it sits on the wall,
          so it is left out there: the dashed line still marks the cap, and the Curve tab gives its value. */}
      {narrow ? null : (
        <text x={PAD.l + iw} y={y(cap) - 8} textAnchor="end" className="v-label">
          Max extra {pct(cap / BPS)}
        </text>
      )}

      {/* the valley */}
      <g className="v-terrain">
        <path d={wallFill} className="v-ground" />
        <path d={wall} className="v-wall" />
      </g>

      {/* your trade: charged climb, free descent */}
      {charged ? <path d={charged} fill={`url(#${id}g)`} /> : null}
      {chargedLine ? <path d={chargedLine} className="v-path v-path-paid" /> : null}
      {freeLine ? <path d={freeLine} className="v-path v-path-free" /> : null}

      {/* axis: price relative to μ, in plain percent */}
      <line x1={PAD.l} x2={PAD.l + iw} y1={floorY} y2={floorY} className="v-axis" />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={floorY} y2={floorY + 5} className="v-axis" />
          <text x={x(t)} y={floorY + 20} textAnchor={t === -reach ? "start" : t === reach ? "end" : "middle"} className="v-tick num">
            {t === 0 ? "μ" : pct(t, true)}
          </text>
        </g>
      ))}
      {narrow ? null : (
        <>
          <text x={PAD.l} y={floorY + 42} className="v-label">
            ← Price lower
          </text>
          <text x={PAD.l + iw} y={floorY + 42} textAnchor="end" className="v-label">
            Price higher →
          </text>
        </>
      )}
      <text x={x(0)} y={floorY + 42} textAnchor="middle" className="v-label v-mu-label">
        {narrow ? (remeasured ? "μ = price now" : "μ = last measured") : remeasured ? "μ, re-measured at the price now" : "μ, the last measured price"}
      </text>

      {/* now */}
      <circle cx={nx} cy={ny} r={6} className="v-now" />
      <text x={nx} y={ny - 14} textAnchor="middle" className="v-label v-now-label">
        Now
      </text>

      {/* your trade's end: the handle (a slider for keyboards and screen readers) */}
      <line x1={tx} x2={tx} y1={ty} y2={floorY} className="v-drop" />
      <g
        className="v-handle"
        transform={`translate(${tx} ${ty})`}
        role="slider"
        tabIndex={0}
        aria-label="Where your trade moves the price"
        aria-valuemin={Math.round(-reach - nowBps)}
        aria-valuemax={Math.round(reach - nowBps)}
        aria-valuenow={Math.round(move)}
        aria-valuetext={`${pct(move, true)}: ${rate > 0 ? `${pct(rate / BPS)} extra to LPs` : "no extra charge"}`}
        onKeyDown={onKey}
      >
        <circle r={22} className="v-hit" />
        {/* the keyboard focus ring: a gap, then a 2 px ring, as on every other control */}
        <circle r={15.5} className="v-focus" />
        <circle r={11} className="v-knob" />
        <path d="M-2.5 -4.5V4.5M2.5 -4.5V4.5" className="v-knob-grip" />
      </g>
    </svg>
  );
}
