import { useEffect, useMemo, useRef, useState } from "react";
import type { PoolSwap } from "../../lib/analytics";

// What the pool's LPs have earned, cumulative, in test USDC: the flat LP fee on every swap underneath, the Pawtom
// charges stacked on top (the part only this pool pays). One step per swap, spaced evenly: testnet trading comes in
// bursts, and on a clock axis a burst would be a cliff and the rest a flat line.

const PAD = { l: 52, r: 12, t: 12, b: 26 };
const fmt = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : 2 });
const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export function EarningsChart({ swaps, fee, height = 220 }: { swaps: PoolSwap[]; fee: number; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts = useMemo(() => {
    const ordered = [...swaps].sort((a, b) => a.time - b.time || a.block - b.block);
    let f = 0;
    let c = 0;
    return ordered.map((s) => {
      f += s.volumeUsdc * fee;
      c += s.chargeUsdc;
      return { t: s.time, fee: f, total: f + c };
    });
  }, [swaps, fee]);

  if (pts.length < 2)
    return (
      <div ref={box}>
        <p className="panel-empty">Not enough swaps yet to draw what LPs have earned.</p>
      </div>
    );

  const H = height;
  const n = pts.length;
  const max = pts[n - 1].total || 1;
  const x = (i: number) => PAD.l + (i / n) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - (v / max) * (H - PAD.t - PAD.b);
  // The top edge of a cumulative step series, left to right: each swap raises it and it holds until the next one.
  const edge = (key: "fee" | "total") => pts.flatMap((p, i) => [[x(i), y(p[key])], [x(i + 1), y(p[key])]] as [number, number][]);
  const line = (xs: [number, number][]) => xs.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join("L");
  const feeTop = edge("fee");
  const totalTop = edge("total");
  const feeArea = `M${x(0)} ${y(0)}L${line(feeTop)}L${x(n)} ${y(0)}Z`;
  // The charges are the band between the fee's edge and the total's edge, so the two never overlap.
  const chargeBand = `M${line(totalTop)}L${line([...feeTop].reverse())}Z`;
  const last = pts[n - 1];
  const t0 = pts[0].t;
  const t1 = last.t;
  const ticks = [0, max / 2, max];

  return (
    <div ref={box} className="earn">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="pc-svg" role="img" aria-label={`Paid to LPs since the first swap: ${fmt(last.total)} test USDC, of which ${fmt(last.total - last.fee)} from Pawtom charges and ${fmt(last.fee)} from the LP fee.`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="pc-grid" />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" className="pc-tick">
              {fmt(v)}
            </text>
          </g>
        ))}
        <path d={feeArea} className="earn-fee" />
        <path d={chargeBand} className="earn-charge" />
        <text x={PAD.l} y={H - 6} className="pc-tick">
          First swap, {day(t0)}
        </text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end" className="pc-tick">
          Latest, {day(t1)} ({n} swaps)
        </text>
      </svg>
      <div className="legend-row">
        <span>
          <i className="k-earn-charge" /> Pawtom charges, {fmt(last.total - last.fee)} USDC
        </span>
        <span>
          <i className="k-earn-fee" /> LP fee, {fmt(last.fee)} USDC
        </span>
      </div>
    </div>
  );
}
