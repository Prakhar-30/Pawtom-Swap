import "../styles/map.css";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { contourPath, sampleField } from "../lib/contours";
import { BPS, avgK, chargeRate } from "../lib/pawtom-math";
import type { PoolSnapshot } from "../lib/chain";
import { PawGlyph } from "./PawGlyph";

// The pool as a survey sheet. Horizontal: price, in bps from the measured price μ. Vertical: seconds since the
// measurement. The terrain is the density of where the price can be after t seconds, p(x, t) ∝ exp(−x²/2σ²t)/√t,
// drawn as contours hanging from the benchmark μ. Beyond the dead zone, hachures thicken with the charge kernel K.

export type MapParams = Pick<PoolSnapshot, "u" | "mu" | "sigma" | "w" | "z" | "cap" | "interval" | "lastCollapse">;

type Props = {
  params: MapParams;
  now: number;
  /** Trade target, in bps from the current price. */
  move: number;
  onMove: (bps: number) => void;
  width: number;
  height: number;
  live: boolean;
};

const T_SPAN = 1.6; // the sheet shows 1.6 windows of time

export function SurveyMap({ params, now, move, onMove, width, height, live }: Props) {
  const { w, z, interval } = params;
  const elapsed = Math.max(0, now - params.lastCollapse);
  const due = elapsed >= interval;
  // At the first swap after T the hook re-measures: μ moves to the current price before the charge is computed.
  const mu = due ? params.u : params.mu;
  const fromMu = (params.u - mu) / BPS;
  const wB = w / BPS;
  const zB = z / BPS;
  const range = Math.max(zB + 3.2 * wB, Math.abs(fromMu) + Math.abs(move) + 2 * wB, 12);

  const padTop = 92;
  const padBottom = 40;
  const plotH = Math.max(120, height - padTop - padBottom);
  const xOf = (bps: number) => width / 2 + (bps / range) * (width / 2);
  const bpsOf = (x: number) => ((x - width / 2) / (width / 2)) * range;
  const tMax = T_SPAN * interval;
  const yOf = (t: number) => padTop + (Math.min(t, tMax) / tMax) * plotH;

  // Terrain: dimensionless, ξ = x / w, τ = t / T, log p = −ξ²/(2τ) − ½ ln τ. Each contour is a teardrop hanging from μ
  // whose depth is τmax = e^(−2c); levels are spaced geometrically in τmax.
  const terrain = useMemo(() => {
    const nx = Math.min(220, Math.round(width / 6));
    const ny = Math.min(120, Math.round(plotH / 6));
    const field = sampleField(nx, ny, (gx, gy) => {
      const xi = ((gx * 2 - 1) * range) / wB;
      const tau = Math.max(1e-3, gy * T_SPAN);
      return -(xi * xi) / (2 * tau) - 0.5 * Math.log(tau);
    });
    const levels: { d: string; index: boolean }[] = [];
    for (let k = 0; k < 18; k++) {
      const tauMax = 0.07 * Math.pow(1.38, k);
      const c = -0.5 * Math.log(tauMax);
      levels.push({ d: contourPath(field, c, width, plotH), index: k % 4 === 3 });
    }
    return levels;
  }, [width, plotH, range, wB]);

  // Hachures beyond the dead zone: darkness follows the charge a move from μ to that point would pay, as a share of
  // the cap, so the ramp is visible; past the distance where the charge reaches the cap they fade out.
  const hachures = useMemo(() => {
    const out: { x: number; o: number }[] = [];
    const sat = zB + 4 * wB;
    for (let x = 0; x <= width; x += 6) {
      const b = Math.abs(bpsOf(x));
      if (b <= zB) continue;
      const share = avgK(0, b * BPS, 0, w, z);
      const fade = Math.max(0, Math.min(1, 1 - (b - sat) / (2 * wB)));
      out.push({ x, o: share * fade });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, range, zB, wB, w, z]);

  // The trade, from the current price to the target, on the "now" line.
  const tNow = Math.min(elapsed, tMax);
  const yNow = yOf(due ? 0 : tNow);
  const x0 = xOf(fromMu);
  const x1 = xOf(fromMu + move);
  const rate = chargeRate(params.u, params.u + move * BPS, mu, w, z, params.cap);

  // Dragging and keyboard.
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  const setFromClientX = useCallback(
    (clientX: number) => {
      const r = svgRef.current?.getBoundingClientRect();
      if (!r) return;
      const bps = bpsOf(((clientX - r.left) / r.width) * width) - fromMu;
      onMove(Math.round(Math.max(-range + 0.5, Math.min(range - 0.5, bps)) * 10) / 10);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, range, fromMu, onMove],
  );
  useEffect(() => {
    if (!dragging) return;
    const up = () => setDragging(false);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [dragging]);

  const charged = rate > 0;
  // Where the move leaves the dead zone (or where it starts, if it starts outside): the charged part begins here.
  const edge = move >= 0 ? Math.max(fromMu, zB) : Math.min(fromMu, -zB);
  const xFree = charged ? xOf(edge) : x1;

  return (
    <svg
      ref={svgRef}
      className="survey-map"
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        (e.target as Element).setPointerCapture?.(e.pointerId);
        setDragging(true);
        setFromClientX(e.clientX);
      }}
      onPointerMove={(e) => dragging && setFromClientX(e.clientX)}
      data-dragging={dragging || undefined}
      aria-label="Survey map of the pool: price distance from the last measurement across, seconds since the measurement down"
      role="group"
    >
      <defs>
        <linearGradient id="fade-g" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.2" />
          <stop offset="0.25" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.8" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="fade" maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
          <rect x={0} y={padTop} width={width} height={plotH} fill="url(#fade-g)" />
        </mask>
      </defs>

      {/* graticule: a 1 bp measuring grid, every 5 bp stronger */}
      <g className="graticule">
        {Array.from({ length: Math.floor(range) * 2 + 1 }, (_, i) => i - Math.floor(range)).map((b) => (
          <line key={b} x1={xOf(b)} x2={xOf(b)} y1={padTop} y2={padTop + plotH} data-major={b % 5 === 0 || undefined} />
        ))}
      </g>

      {/* hachures: where moves start to pay */}
      <g className="hachures" mask="url(#fade)">
        {hachures.map((h) => (
          <line key={h.x} x1={h.x} x2={h.x} y1={padTop} y2={padTop + plotH} style={{ opacity: `calc(${h.o.toFixed(3)} * var(--hachure-max))` }} />
        ))}
      </g>

      {/* terrain contours hanging from the benchmark μ */}
      <g transform={`translate(${xOf(0) - width / 2} ${padTop})`} className="terrain">
        {terrain.map((l, i) => (
          <path key={i} d={l.d} data-index={l.index || undefined} />
        ))}
      </g>

      {/* dead zone */}
      <g className="deadzone">
        <line x1={xOf(-zB)} x2={xOf(-zB)} y1={padTop} y2={padTop + plotH} />
        <line x1={xOf(zB)} x2={xOf(zB)} y1={padTop} y2={padTop + plotH} />
        <text x={xOf(zB) + 8} y={padTop + plotH - 30}>
          dead zone ±{zB.toFixed(1)} bps
        </text>
        <text x={xOf(zB) + 8} y={padTop + plotH - 12} className="sub">
          equal to the LP fee
        </text>
      </g>

      {/* the window: T and the packet width w = σ√T */}
      <g className="window">
        <line x1={0} x2={width} y1={yOf(interval)} y2={yOf(interval)} />
        <text x={16} y={yOf(interval) - 8}>
          {interval} s window
        </text>
        <line className="wbar" x1={xOf(0)} x2={xOf(wB)} y1={yOf(interval) + 14} y2={yOf(interval) + 14} />
        <text x={xOf(wB) + 8} y={yOf(interval) + 19} className="sub">
          w = σ√T = {wB.toFixed(2)} bps
        </text>
      </g>

      {/* benchmark μ */}
      <g className="benchmark" transform={`translate(${xOf(0)} ${padTop})`}>
        <path d="M0 -14 L11 6 L-11 6 Z" />
        <circle r={2.2} cy={-1} />
      </g>
      <text className="benchmark-label" x={xOf(0)} y={padTop - 24} textAnchor="middle">
        μ, the measured price
      </text>

      {/* the move */}
      <g className={`move ${charged ? "is-charged" : ""}`}>
        <line className="now" x1={0} x2={width} y1={yNow} y2={yNow} />
        <text className="now-label" x={width - 16} y={yNow + 40} textAnchor="end">
          {due ? "window due: the next swap re-measures μ here" : `now, ${Math.round(elapsed)} s after the measurement`}
        </text>
        <line className="path" x1={x0} x2={xFree} y1={yNow} y2={yNow} />
        {charged ? <line className="path-charged" x1={xFree} x2={x1} y1={yNow} y2={yNow} /> : null}
        {charged ? <line className="edge-tick" x1={xFree} x2={xFree} y1={yNow - 10} y2={yNow + 10} /> : null}
        <circle className="here" cx={x0} cy={yNow} r={5} />
      </g>

      {/* the handle: Pawtom, at the trade's end */}
      <foreignObject x={Math.max(0, Math.min(width - 56, x1 - 28))} y={yNow - 28} width={56} height={56} className="handle-wrap">
        <div
          className="handle"
          role="slider"
          tabIndex={0}
          aria-label="Trade size: how far your swap moves the price"
          aria-valuemin={-Math.round(range)}
          aria-valuemax={Math.round(range)}
          aria-valuenow={move}
          aria-valuetext={`${move > 0 ? "+" : ""}${move.toFixed(1)} bps, pays ${(rate / BPS).toFixed(1)} bps to LPs`}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 2 : 0.5;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") onMove(Math.min(range, move + step));
            else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onMove(Math.max(-range, move - step));
            else return;
            e.preventDefault();
          }}
        >
          <PawGlyph size={36} />
        </div>
      </foreignObject>

      {/* scale bar, survey style: the smallest round length that leaves room for both labels */}
      {(() => {
        const unit = xOf(1) - xOf(0);
        const bps = [5, 10, 20, 50, 100].find((b) => b * unit >= 64) ?? 100;
        const len = bps * unit;
        return (
          <g className="scalebar" transform={`translate(24 ${padTop + plotH - 18})`}>
            <rect x={0} y={0} width={len / 2} height={5} className="sb-a" />
            <rect x={len / 2} y={0} width={len / 2} height={5} className="sb-b" />
            <text x={0} y={-6}>0</text>
            <text x={len} y={-6} textAnchor="end">
              {bps} bps
            </text>
          </g>
        );
      })()}

      {!live ? (
        <text className="loading" x={width / 2} y={padTop + plotH + 36} textAnchor="middle">
          reading the live pool
        </text>
      ) : null}
    </svg>
  );
}
