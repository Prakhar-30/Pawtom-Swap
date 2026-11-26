import { useEffect, useMemo, useRef, useState } from "react";
import { displayMoveBps, displayPrice } from "../../lib/chain";
import type { Measurement, PoolSwap } from "../../lib/analytics";

// The pool price after each swap, and the swaps that paid a charge (continuing the last block's move, or bidding for
// priority).
// One y-axis (USDC per WETH). Swaps are spaced evenly in order: a testnet trades in bursts, so a time axis would
// crush most of them into a few pixels; the tooltip and the end labels carry the times.

type Props = { swaps: PoolSwap[]; height?: number };

/** The chart draws at its container's real width, so text and marks keep their size on a phone. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(960);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

const PAD = { l: 56, r: 16, t: 16, b: 28 };
const fmtP = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: v >= 1000 ? 0 : 2 });
const when = (t: number) => new Date(t * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function niceTicks(min: number, max: number, n = 4) {
  const span = max - min || 1;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}

export function PriceChart({ swaps, height }: Props) {
  const { ref: box, w: W } = useWidth();
  const H = height ?? (W < 600 ? 220 : 300);
  const pts = useMemo(() => {
    const ordered = [...swaps].sort((a, b) => a.time - b.time || a.block - b.block);
    return ordered.map((s) => ({ s, price: displayPrice(s.u) }));
  }, [swaps]);

  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  if (pts.length < 2)
    return (
      <div ref={box}>
        <p className="panel-empty">Not enough swaps in this range to draw a chart. Try a longer range.</p>
      </div>
    );

  const vals = pts.map((p) => p.price);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const padV = (hi - lo) * 0.08 || hi * 0.002;
  lo -= padV;
  hi += padV;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (i / (pts.length - 1)) * iw;
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * ih;
  const ticks = niceTicks(lo, hi);

  const priceLine = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.price).toFixed(1)}`).join("");
  const maxCharge = Math.max(...pts.map((p) => p.s.chargeUsdc));

  const pick = (clientX: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((px - PAD.l) / iw) * (pts.length - 1)))));
  };
  const h = hover !== null ? pts[hover] : null;
  const tipLeft = hover !== null ? (x(hover) / W) * 100 : 0;

  return (
    <div className="pc" ref={box}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="pc-svg"
        role="img"
        aria-label={`Pool price after each of ${pts.length} swaps, from ${fmtP(pts[0].price)} to ${fmtP(pts[pts.length - 1].price)} USDC per WETH. Charged swaps are marked. The tables below list the values.`}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setHover((h) => h ?? pts.length - 1)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          setHover((h) => Math.max(0, Math.min(pts.length - 1, (h ?? pts.length - 1) + d * (e.shiftKey ? 10 : 1))));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="pc-grid" />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" className="pc-tick">
              {fmtP(t)}
            </text>
          </g>
        ))}
        <path d={priceLine} className="pc-price" />
        {pts.map((p, i) =>
          p.s.chargeUsdc > 0 ? (
            <circle key={p.s.tx + i} cx={x(i)} cy={y(p.price)} r={4 + 3 * Math.sqrt(p.s.chargeUsdc / (maxCharge || 1))} className="pc-dot" />
          ) : null,
        )}
        {h && hover !== null ? (
          <g className="pc-cross" aria-hidden>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ih} />
            <circle cx={x(hover)} cy={y(h.price)} r={4} />
          </g>
        ) : null}
        <text x={PAD.l} y={H - 8} className="pc-tick">
          {when(pts[0].s.time)}
        </text>
        <text x={W - PAD.r} y={H - 8} textAnchor="end" className="pc-tick">
          {when(pts[pts.length - 1].s.time)}
        </text>
      </svg>
      {h ? (
        <div className="pc-tip" style={{ left: `${tipLeft}%` }} data-flip={tipLeft > 60 || undefined} role="status">
          <span className="pc-tip-time">{when(h.s.time)}</span>
          <span className="pc-tip-row">
            <i className="k-line k-price" /> <b className="num">{fmtP(h.price)}</b> price after the swap
          </span>
          <span className="pc-tip-row">
            <i className="k-line k-blank" /> {h.s.direction === "with" ? "continued the last block's move" : h.s.direction === "against" ? "against the last block's move" : "no measured move"}
          </span>
          <span className="pc-tip-row">
            <i className="k-line k-charge" />{" "}
            <b className="num">{h.s.chargeUsdc > 0 ? `${h.s.chargeUsdc < 0.0001 ? "under 0.0001" : h.s.chargeUsdc.toFixed(4)} USDC` : "none"}</b> charge to LPs
          </span>
          <span className="pc-tip-row">
            <i className="k-line k-blank" /> <b className="num">{h.s.volumeUsdc.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC</b> swap size
          </span>
        </div>
      ) : null}
      <p className="legend-row">
        <span>
          <i className="k-line k-price" /> pool price after each swap
        </span>
        <span>
          <i className="k-dot" /> swap that paid a charge (size = charge)
        </span>
      </p>
    </div>
  );
}

/** σ at each measurement: its own chart, its own axis (never a second y-scale on the price chart). */
export function SigmaChart({ measurements, height = 180 }: { measurements: Measurement[]; height?: number }) {
  const pts = [...measurements].sort((a, b) => a.time - b.time);
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const { ref: box, w: W } = useWidth();
  if (pts.length < 2)
    return (
      <div ref={box}>
        <p className="panel-empty">Fewer than two measurements in this range.</p>
      </div>
    );
  const H = height;
  const vals = pts.map((p) => p.sigma * Math.sqrt(60) * 1e4); // bps per minute
  const hi = Math.max(...vals) * 1.15 || 1;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (i / (pts.length - 1)) * iw;
  const y = (v: number) => PAD.t + (1 - v / hi) * ih;
  const ticks = niceTicks(0, hi, 3);
  const path = vals.map((v, i) => `${i ? `H${x(i).toFixed(1)}V` : `M${x(i).toFixed(1)} `}${y(v).toFixed(1)}`).join("");
  const pick = (cx: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((cx - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((px - PAD.l) / iw) * (pts.length - 1)))));
  };
  return (
    <div className="pc" ref={box}>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="pc-svg"
        role="img"
        tabIndex={0}
        aria-label={`Volatility σ at each of ${pts.length} measurements, in basis points per minute, up to ${hi.toFixed(2)}.`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setHover((h) => h ?? pts.length - 1)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          setHover((h) => Math.max(0, Math.min(pts.length - 1, (h ?? pts.length - 1) + d)));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="pc-grid" />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" className="pc-tick">
              {t.toFixed(t < 1 ? 2 : 1)}
            </text>
          </g>
        ))}
        <path d={path} className="pc-sigma" />
        {hover !== null ? (
          <g className="pc-cross" aria-hidden>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ih} />
            <circle cx={x(hover)} cy={y(vals[hover])} r={4} />
          </g>
        ) : null}
        <text x={PAD.l} y={H - 8} className="pc-tick">
          {when(pts[0].time)}
        </text>
        <text x={W - PAD.r} y={H - 8} textAnchor="end" className="pc-tick">
          {when(pts[pts.length - 1].time)}
        </text>
      </svg>
      {hover !== null ? (
        <div className="pc-tip" style={{ left: `${(x(hover) / W) * 100}%` }} data-flip={x(hover) / W > 0.6 || undefined} role="status">
          <span className="pc-tip-time">{when(pts[hover].time)}</span>
          <span className="pc-tip-row">
            <b className="num">{vals[hover].toFixed(2)} bps</b> σ per minute
          </span>
          <span className="pc-tip-row">
            <b className="num">{`${displayMoveBps(pts[hover].delta) > 0 ? "+" : ""}${displayMoveBps(pts[hover].delta).toFixed(2)} bps`}</b> measured move
          </span>
        </div>
      ) : null}
    </div>
  );
}
