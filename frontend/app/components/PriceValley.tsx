import "../styles/valley.css";

import { useCallback, useId, useRef } from "react";
import type { PoolSnapshot } from "../lib/chain";
import { BPS, momentumRate } from "../lib/pawtom-math";

// The momentum valley: what continuing the market's last move costs, as a landscape a trader can read at a glance.
//   - Across: how far the price moved in the last block that traded (the hook's measurement), in percent.
//   - The floor around zero is the free zone (the dead zone): a quiet block is not a trend, so nothing extra is due.
//   - The walls are the momentum charge a swap pays for pushing the price further the same way: they rise with the
//     size of the measured move, at the pace of the pool's own volatility, and level off at the cap.
//   - A swap against the move is free: it pays only the LP fee, whatever the wall height.
// The geometry is the hook's own kernel (MECHANISM.md): height(m) = cap * K(|m| - z), K(x) = 1 - exp(-x^2/2w^2).

export type ValleyParams = Pick<PoolSnapshot, "w" | "z" | "cap">;

type Props = {
  params: ValleyParams;
  /** The measured move, in bps of the displayed price (positive: the price rose). */
  measured: number;
  /** Makes the marker a slider: "what if the last block had moved this much". */
  onMeasured?: (bps: number) => void;
  /** Your trade's direction on the displayed price: +1 pushes it up, -1 down, 0 none yet. */
  trade?: -1 | 0 | 1;
  width: number;
  height: number;
};

const PAD = { l: 16, r: 16, t: 40, b: 56 };
/** bps → percent with 2 to 3 decimals, as traders read it (4.5 bps → 0.045%). */
const pct = (bps: number, sign = false) => {
  const v = (bps / 100).toFixed(3).replace(/0$/, "");
  return `${sign && bps > 0 ? "+" : ""}${v}%`;
};

export function PriceValley({ params, measured, onMeasured, trade = 0, width, height }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const { w, z, cap } = params;
  // The view spans where the charge builds: the free zone plus a few widths. Beyond z + 4.5w the wall is flat at the
  // cap, so a larger measured move is drawn at the edge, labelled with its real size.
  const reach = Math.max(2, Math.ceil(((z + 4.5 * w) / BPS) * 2) / 2);
  const shown = Math.max(-reach, Math.min(reach, measured));
  const offScale = Math.abs(measured) > reach;
  const iw = Math.max(1, width - PAD.l - PAD.r);
  const ih = Math.max(1, height - PAD.t - PAD.b);
  const x = (bps: number) => PAD.l + ((bps + reach) / (2 * reach)) * iw;
  const bpsAt = (px: number) => ((px - PAD.l) / iw) * 2 * reach - reach;
  const h = (bps: number) => momentumRate(bps * BPS, w, z, cap); // wall height, as a rate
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

  const rate = h(measured);
  const zBps = z / BPS;
  const withMove = trade !== 0 && measured !== 0 && Math.sign(measured) === trade;

  const setFromClient = useCallback(
    (clientX: number) => {
      const r = svgRef.current?.getBoundingClientRect();
      if (!r || !onMeasured) return;
      const b = bpsAt(((clientX - r.left) / r.width) * width);
      onMeasured(Math.round(Math.max(-reach, Math.min(reach, b)) * 10) / 10);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, reach, onMeasured],
  );
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onMeasured) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setFromClient(e.clientX);
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (onMeasured && e.buttons & 1) setFromClient(e.clientX);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!onMeasured) return;
    const step = e.shiftKey ? 1 : 0.1;
    const lim = (v: number) => Math.round(Math.max(-reach, Math.min(reach, v)) * 10) / 10;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") onMeasured(lim(measured + step));
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onMeasured(lim(measured - step));
    else if (e.key === "Home") onMeasured(lim(-reach));
    else if (e.key === "End") onMeasured(lim(reach));
    else return;
    e.preventDefault();
  };

  if (width < 40 || height < 40) return null;
  // The free zone's edge ticks only when they have room beside zero.
  const ticks = x(zBps) - x(0) >= 44 ? [-reach, -zBps, 0, zBps, reach] : [-reach, 0, reach];
  const narrow = width < 560;
  const mx = x(shown);
  const my = y(rate);
  const floorY = PAD.t + ih;
  const summary =
    rate > 0
      ? `The last block moved the price ${pct(measured, true)}: a swap that keeps pushing it the same way pays ${pct(rate / BPS)} extra to LPs; a swap against it pays only the LP fee.`
      : `The last block moved the price ${pct(measured, true)}: inside the free zone, so no swap pays extra.`;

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
      <title id={`${id}t`}>{summary}</title>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--lp)" stopOpacity="0.32" />
          <stop offset="1" stopColor="var(--lp)" stopOpacity="0.06" />
        </linearGradient>
      </defs>

      {/* the free zone: a quiet block */}
      <rect x={x(-zBps)} y={PAD.t} width={Math.max(0, x(zBps) - x(-zBps))} height={ih} className="v-free" />
      <text x={x(0)} y={PAD.t - 12} textAnchor="middle" className="v-label v-free-label">
        Free zone ±{zBps.toFixed(1)} bps
      </text>
      {/* the cap */}
      <line x1={PAD.l} x2={PAD.l + iw} y1={y(cap)} y2={y(cap)} className="v-cap" />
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

      {/* the charge a continuing swap pays at this measurement: the height of the wall under the marker */}
      {rate > 0 ? <line x1={mx} x2={mx} y1={my} y2={floorY} className={`v-path ${withMove || trade === 0 ? "v-path-paid" : "v-path-free"}`} /> : null}

      {/* axis: the last block's move, in plain percent */}
      <line x1={PAD.l} x2={PAD.l + iw} y1={floorY} y2={floorY} className="v-axis" />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={floorY} y2={floorY + 5} className="v-axis" />
          <text x={x(t)} y={floorY + 20} textAnchor={t === -reach ? "start" : t === reach ? "end" : "middle"} className="v-tick num">
            {t === 0 ? "0" : pct(t, true)}
          </text>
        </g>
      ))}
      {narrow ? null : (
        <>
          <text x={PAD.l} y={floorY + 42} className="v-label">
            ← Last block: price fell
          </text>
          <text x={PAD.l + iw} y={floorY + 42} textAnchor="end" className="v-label">
            Last block: price rose →
          </text>
        </>
      )}
      <text x={x(0)} y={floorY + 42} textAnchor="middle" className="v-label v-mu-label">
        {narrow ? "No move" : "No move: nothing to continue"}
      </text>

      {/* the measured move: a slider on the landing, a read-only marker on the swap page */}
      <line x1={mx} x2={mx} y1={my} y2={floorY} className="v-drop" />
      {onMeasured ? (
        <g
          className="v-handle"
          transform={`translate(${mx} ${my})`}
          role="slider"
          tabIndex={0}
          aria-label="How far the last block moved the price"
          aria-valuemin={-reach}
          aria-valuemax={reach}
          aria-valuenow={measured}
          aria-valuetext={`${pct(measured, true)}: ${rate > 0 ? `${pct(rate / BPS)} extra for a swap that continues it` : "no extra charge"}`}
          onKeyDown={onKey}
        >
          <circle r={22} className="v-hit" />
          <circle r={15.5} className="v-focus" />
          <circle r={11} className="v-knob" />
          <path d="M-2.5 -4.5V4.5M2.5 -4.5V4.5" className="v-knob-grip" />
        </g>
      ) : (
        <>
          <circle cx={mx} cy={my} r={6} className="v-now" />
          {/* below the point when it sits on the cap line, and anchored inward near either edge */}
          <text
            x={mx}
            y={rate >= 0.9 * cap ? my + 22 : my - 14}
            textAnchor={mx > PAD.l + iw * 0.75 ? "end" : mx < PAD.l + iw * 0.25 ? "start" : "middle"}
            className="v-label v-now-label"
          >
            {`${trade === 0 ? "Last block" : withMove ? "Your swap continues it" : "Your swap goes against it"}${offScale ? ` (${pct(measured, true)})` : ""}`}
          </text>
        </>
      )}
    </svg>
  );
}
