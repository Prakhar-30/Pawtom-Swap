import "../styles/momentum.css";

import { useId } from "react";
import type { PoolSnapshot } from "../lib/chain";
import { BPS, momentumRate } from "../lib/pawtom-math";

// What the momentum charge means for the next swap, read as a receipt rather than a curve:
//   1. the last block's move, shown as a step on a price line;
//   2. the two swaps you could make now, side by side, each with what it pays: the LP fee for both, plus the
//      momentum charge for the one that keeps pushing the price the same way.
// The charge is the hook's own kernel (MECHANISM.md): rate(m) = cap * K(|m| - z), K(x) = 1 - exp(-x^2/2w^2).

export type MomentumParams = Pick<PoolSnapshot, "w" | "z" | "cap" | "fee">;

type Props = {
  params: MomentumParams;
  /** The measured move, in bps of the displayed price (USDC per WETH; positive: the price rose). */
  measured: number;
  /** Adds a slider: "what if the last block had moved this much". */
  onMeasured?: (bps: number) => void;
  /** Your trade's direction on the displayed price: +1 buys WETH (pushes it up), -1 sells, 0 none yet. */
  trade?: -1 | 0 | 1;
};

/** bps → percent as traders read it (4.5 bps → 0.045%). */
const pct = (bps: number, sign = false) => {
  const v = (bps / 100).toFixed(3).replace(/0$/, "");
  return `${sign && bps > 0 ? "+" : ""}${v}%`;
};

// The blocks before the last one wander a little; only the last one is the reader's.
const EARLIER = [0.18, -0.12, 0.08, -0.2, 0.1, -0.06];

function BlockSteps({ measured, reach }: { measured: number; reach: number }) {
  const W = 280;
  const H = 72;
  const n = EARLIER.length + 1;
  const bw = W / n;
  const scale = (H / 2 - 8) / reach;
  let p = H / 2 + (Math.max(-reach, Math.min(reach, measured)) * scale) / 2; // start so the last step stays centred
  const ys: number[] = [p];
  for (const d of EARLIER) ys.push((p -= d * reach * scale * 0.5));
  const before = ys[ys.length - 1];
  const after = before - Math.max(-reach, Math.min(reach, measured)) * scale;
  let d = `M0 ${ys[0].toFixed(1)}`;
  for (let i = 0; i < EARLIER.length; i++) d += `H${((i + 1) * bw).toFixed(1)}V${ys[i + 1].toFixed(1)}`;
  const lastX = (n - 1) * bw;
  return (
    <svg className="mc-steps" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <rect x={lastX} y={0} width={bw} height={H} className="mc-steps-last" />
      {Array.from({ length: n - 1 }, (_, i) => (
        <line key={i} x1={(i + 1) * bw} x2={(i + 1) * bw} y1={0} y2={H} className="mc-steps-sep" />
      ))}
      <path d={d} className="mc-steps-line" vectorEffect="non-scaling-stroke" />
      <path d={`M${lastX} ${before.toFixed(1)}H${(lastX + bw * 0.5).toFixed(1)}V${after.toFixed(1)}H${W}`} className="mc-steps-move" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function MomentumCompare({ params, measured, onMeasured, trade = 0 }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const { w, z, cap, fee } = params;
  // The slider spans where the charge builds: past z + 4.5w it is flat at the cap.
  const reach = Math.max(2, Math.ceil(((z + 4.5 * w) / BPS) * 2) / 2);
  const rate = momentumRate(measured * BPS, w, z, cap);
  const zBps = z / BPS;
  const feeBps = fee / BPS;
  const extraBps = rate / BPS;
  const maxBps = feeBps + cap / BPS;
  const moved = measured === 0 ? 0 : (Math.sign(measured) as -1 | 1);

  // Buying WETH pushes the displayed price up; selling pushes it down.
  const lanes = ([1, -1] as const).map((dir) => {
    const continues = moved !== 0 && dir === moved;
    const extra = continues ? extraBps : 0;
    return { dir, continues, extra, total: feeBps + extra };
  });

  const status =
    moved === 0
      ? "No move to continue, so no swap pays extra."
      : rate === 0
        ? `Inside the ±${zBps.toFixed(1)} bps free zone: a move this small is not a trend, so no swap pays extra.`
        : `A swap that keeps pushing the price ${moved > 0 ? "up" : "down"} pays ${pct(extraBps)} extra, all of it to LPs.`;

  return (
    <div className="mc" role="group" aria-labelledby={`${id}h`}>
      <div className="mc-move">
        <div className="mc-move-text">
          <p className="mc-cap" id={`${id}h`}>
            {onMeasured ? "If the last block moved the price" : "The last block moved the price"}
          </p>
          <p className="mc-big num" data-dir={moved}>
            {moved === 0 ? (
              "No move"
            ) : (
              <>
                <span aria-hidden>{moved > 0 ? "▲" : "▼"}</span> {pct(measured, true)}
              </>
            )}
          </p>
        </div>
        <div className="mc-steps-wrap">
          <BlockSteps measured={measured} reach={reach} />
          <span className="mc-steps-tag">Last block</span>
        </div>
      </div>

      {onMeasured ? (
        <div className="mc-slider">
          <div className="mc-track">
            <span
              className="mc-free"
              style={{ left: `${((reach - zBps) / (2 * reach)) * 100}%`, width: `${(zBps / reach) * 100}%` }}
              aria-hidden
            />
            <input
              type="range"
              min={-reach}
              max={reach}
              step={0.1}
              value={Math.max(-reach, Math.min(reach, measured))}
              onChange={(e) => onMeasured(Number(e.currentTarget.value))}
              aria-label="How far the last block moved the price, in basis points"
              aria-valuetext={`${pct(measured, true)}: ${rate > 0 ? `${pct(extraBps)} extra for a swap that continues it` : "no extra charge"}`}
            />
          </div>
          <div className="mc-scale">
            <span>Price fell</span>
            <span className="mc-scale-free">Free zone</span>
            <span>Price rose</span>
          </div>
        </div>
      ) : null}

      <ul className="mc-lanes" aria-live="polite">
        {lanes.map((l) => (
          <li key={l.dir} className="mc-lane" data-continues={l.continues || undefined} data-yours={trade === l.dir || undefined}>
            <div className="mc-lane-head">
              <span className="mc-lane-name">{l.dir > 0 ? "Buy WETH" : "Sell WETH"}</span>
              <span className="mc-lane-role">
                {trade === l.dir ? "Your swap, " : ""}
                {moved === 0 ? "no move to follow" : l.continues ? "continues the move" : "goes against it"}
              </span>
              <span className="mc-lane-total num">{pct(l.total)}</span>
            </div>
            <div className="mc-bar" aria-hidden>
              <span className="mc-bar-fee" style={{ width: `${(feeBps / maxBps) * 100}%` }} />
              <span className="mc-bar-extra" style={{ width: `${(l.extra / maxBps) * 100}%` }} />
            </div>
            <p className="mc-lane-split">
              <span className="num">{pct(feeBps)}</span> LP fee
              {l.extra > 0 ? (
                <>
                  {" "}
                  + <span className="num mc-extra-text">{pct(l.extra)}</span> momentum charge to LPs
                </>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
      <p className="mc-status">{status}</p>
    </div>
  );
}
