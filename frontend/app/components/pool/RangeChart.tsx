import { useCallback, useMemo, useRef, useState } from "react";
import { SPACING, liquidityAt, priceAtTick, type LiquidityBand } from "../../lib/pool";

// Liquidity by price, with the current price, the measured price μ and its dead zone, and the chosen range. Prices
// increase left to right; because a higher tick is a lower USDC-per-WETH price, x runs against the tick.

type Props = {
  bands: LiquidityBand[];
  currentTick: number;
  muTick: number;
  deadZoneTicks: number;
  lower: number;
  upper: number;
  /** Omit for a read-only chart. */
  onChange?: (lower: number, upper: number) => void;
  height?: number;
  /** The liquidity history could not be read (yet): say so instead of drawing an empty pool. */
  status?: "loading" | "error" | "ready";
  /** Retry reading the liquidity history now. */
  onRetry?: () => void;
};

const W = 640;
const fmt = (p: number) => (p >= 1000 ? p.toLocaleString("en-US", { maximumFractionDigits: 0 }) : p.toPrecision(4));

export function RangeChart({ bands, currentTick, muTick, deadZoneTicks, lower, upper, onChange, height = 260, status = "ready", onRetry }: Props) {
  const H = height;
  const padB = 28;
  const plotH = H - padB - 16;
  // View: the range plus room either side, never narrower than ±3% of price.
  const baseSpan = Math.max(600, (upper - lower) * 1.8, Math.abs(currentTick - (lower + upper) / 2) * 2.6);
  const [zoom, setZoom] = useState(1);
  const span = baseSpan / zoom;
  const center = (lower + upper) / 2;
  const tMin = center - span / 2;
  const tMax = center + span / 2;
  const x = useCallback((tick: number) => ((tMax - tick) / (tMax - tMin)) * W, [tMin, tMax]);
  const tickAtX = useCallback((px: number) => tMax - (px / W) * (tMax - tMin), [tMin, tMax]);

  const bars = useMemo(() => {
    const n = 64;
    const out: { x: number; w: number; h: number }[] = [];
    let max = 0;
    const vals: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = tMin + ((i + 0.5) / n) * (tMax - tMin);
      const v = liquidityAt(bands, t);
      vals.push(v);
      max = Math.max(max, v);
    }
    for (let i = 0; i < n; i++) {
      const t0 = tMin + (i / n) * (tMax - tMin);
      const t1 = tMin + ((i + 1) / n) * (tMax - tMin);
      out.push({ x: Math.min(x(t0), x(t1)), w: Math.abs(x(t1) - x(t0)) - 1, h: max ? (vals[i] / max) * plotH * 0.86 : 0 });
    }
    return out;
  }, [bands, tMin, tMax, plotH, x]);

  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<"lower" | "upper" | null>(null);
  const onMove = (clientX: number) => {
    if (!drag.current || !onChange || !svgRef.current) return;
    const r = svgRef.current.getBoundingClientRect();
    const t = Math.round(tickAtX(((clientX - r.left) / r.width) * W) / SPACING) * SPACING;
    if (drag.current === "lower") onChange(Math.min(t, upper - SPACING), upper);
    else onChange(lower, Math.max(t, lower + SPACING));
  };

  // The left handle is the upper tick (the minimum price), the right handle the lower tick (the maximum price).
  const xl = x(upper);
  const xr = x(lower);
  // As sliders the handles report prices: the left one is the minimum price, the right one the maximum.
  const handle = (which: "lower" | "upper", px: number, label: string) => (
    <g
      className="rc-handle"
      aria-hidden={onChange ? undefined : true}
      aria-valuenow={onChange ? Math.round(priceAtTick(which === "upper" ? upper : lower)) : undefined}
      aria-valuemin={onChange ? Math.round(priceAtTick(tMax)) : undefined}
      aria-valuemax={onChange ? Math.round(priceAtTick(tMin)) : undefined}
      aria-valuetext={onChange ? `${fmt(priceAtTick(which === "upper" ? upper : lower))} USDC per WETH` : undefined}
      transform={`translate(${px} 0)`}
      onPointerDown={(e) => {
        if (!onChange) return;
        (e.target as Element).setPointerCapture?.(e.pointerId);
        drag.current = which;
      }}
      role={onChange ? "slider" : undefined}
      aria-label={onChange ? label : undefined}
      tabIndex={onChange ? 0 : undefined}
      onKeyDown={(e) => {
        if (!onChange) return;
        // Arrow right raises the price, which lowers the tick.
        const step = (e.shiftKey ? 10 : 1) * SPACING * (e.key === "ArrowRight" ? -1 : e.key === "ArrowLeft" ? 1 : 0);
        if (!step) return;
        e.preventDefault();
        if (which === "lower") onChange(Math.min(lower + step, upper - SPACING), upper);
        else onChange(lower, Math.max(upper + step, lower + SPACING));
      }}
    >
      <line y1={8} y2={plotH + 16} />
      {onChange ? <rect className="rc-hit" x={-18} y={8} width={36} height={plotH + 8} /> : null}
      {onChange ? <rect x={-7} y={plotH / 2 - 14} width={14} height={28} rx={5} /> : null}
    </g>
  );

  return (
    <figure className="range-chart">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        onPointerMove={(e) => onMove(e.clientX)}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
        role={onChange ? "group" : "img"}
        aria-label={`Liquidity by price. Your range ${fmt(priceAtTick(upper))} to ${fmt(priceAtTick(lower))} USDC per WETH; price now ${fmt(priceAtTick(currentTick))}.`}
      >
        <rect x={Math.min(xl, xr)} y={8} width={Math.abs(xr - xl)} height={plotH + 8} className="rc-range" />
        <rect x={Math.min(x(muTick - deadZoneTicks), x(muTick + deadZoneTicks))} y={8} width={Math.abs(x(muTick - deadZoneTicks) - x(muTick + deadZoneTicks))} height={plotH + 8} className="rc-deadzone" />
        {bars.map((b, i) => (
          <rect key={i} x={b.x} y={plotH + 16 - b.h} width={Math.max(0, b.w)} height={b.h} className="rc-bar" />
        ))}
        <line x1={0} x2={W} y1={plotH + 16} y2={plotH + 16} className="rc-axis" />
        <line x1={x(currentTick)} x2={x(currentTick)} y1={4} y2={plotH + 16} className="rc-now" />
        <path d={`M${x(muTick)} ${plotH + 16} l6 9 h-12 Z`} className="rc-mu" />
        {handle("upper", xl, "Minimum price handle")}
        {handle("lower", xr, "Maximum price handle")}
        {status !== "ready" ? (
          <text x={W / 2} y={plotH / 2 + 8} textAnchor="middle" className="rc-status">
            {status === "loading" ? "Reading the pool's liquidity…" : "Couldn’t read the liquidity history yet"}
          </text>
        ) : null}
        <text x={x(currentTick)} y={H - 4} textAnchor="middle" className="rc-label-now">
          {fmt(priceAtTick(currentTick))} now
        </text>
      </svg>
      <div className="rc-tools">
        <span className="rc-legend">
          <i className="k-range" /> your range <i className="k-dz" /> dead zone around μ <i className="k-bar" /> liquidity
        </span>
        <span className="rc-zoom">
          {status === "error" && onRetry ? (
            <button type="button" className="btn btn-sm" onClick={onRetry}>
              Try again
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, z / 1.6))}>
            −
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(8, z * 1.6))}>
            +
          </button>
        </span>
      </div>
    </figure>
  );
}
