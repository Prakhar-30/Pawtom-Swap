import "../styles/dashboard.css";
import "../styles/analytics.css";

import { EXPLORER } from "../lib/contracts";
import { displayPrice } from "../lib/chain";
import { useAnalytics, type Analytics } from "../lib/analytics";
import { useNow } from "../lib/usePool";

export const meta = () => [{ title: "Analytics on Pawtom" }];

const fmt = (v: number, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const when = (t: number) =>
  new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const usdc = (v: number) => (v > 0 && v < 0.0001 ? "under 0.0001 USDC" : `${fmt(v, 4)} USDC`);

function Tiles({ a }: { a: Analytics }) {
  const avgBps = a.totals.volumeUsdc > 0 ? (a.totals.chargeUsdc / a.totals.volumeUsdc) * 1e4 : 0;
  const tiles = [
    { label: "Swaps through the pool", value: a.totals.swaps.toLocaleString("en-US") },
    { label: "Charged", value: `${a.totals.charged} of ${a.totals.swaps}` },
    { label: "Charges paid to LPs", value: `${fmt(a.totals.chargeUsdc)} test USDC` },
    { label: "Average charge", value: `${fmt(avgBps, 1)} bps of volume` },
  ];
  return (
    <section className="tiles" aria-label="Totals">
      {tiles.map((t) => (
        <div key={t.label} className="tile">
          <p className="tile-label">{t.label}</p>
          <p className="tile-value num">{t.value}</p>
        </div>
      ))}
    </section>
  );
}

function DirectionChart({ a }: { a: Analytics }) {
  // Charge per 1,000 test USDC traded, for swaps moving the price away from μ vs back toward it.
  const rows = (["away", "toward"] as const).map((k) => {
    const d = a.byDirection[k];
    return { k, per: d.volumeUsdc > 0 ? (d.chargeUsdc / d.volumeUsdc) * 1000 : 0, count: d.count, vol: d.volumeUsdc };
  });
  const max = Math.max(0.0001, ...rows.map((r) => r.per));
  return (
    <section className="panel chart-panel" aria-labelledby="dir-title">
      <h2 id="dir-title">Who pays: moves away from the measured price, or back toward it</h2>
      <div className="bars">
        {rows.map((r) => (
          <div key={r.k} className="bar-row" data-kind={r.k}>
            <span className="bar-label">{r.k === "away" ? "Away from μ" : "Toward μ"}</span>
            <span className="bar-track">
              <span className="bar-fill" style={{ width: `${(r.per / max) * 100}%` }} />
            </span>
            <span className="bar-value num">
              {fmt(r.per, 3)} per 1,000 USDC <span className="bar-sub">({r.count} swaps, {fmt(r.vol, 0)} USDC)</span>
            </span>
          </div>
        ))}
      </div>
      <p className="panel-foot">
        Testnet, live: each swap is classed by whether it ended farther from the measured price μ in force than it
        started. By design only moves away from μ pay. A charge per 1,000 USDC traded, valued at each swap's price.
      </p>
      <div className="reference">
        <h3>For comparison: real flow on Unichain mainnet</h3>
        <p>
          Re-pricing three days of the live ETH/USDC pool with Pawtom, swaps that pushed the price away from Binance's
          paid <b className="num">10.23 bps</b> per dollar; swaps that brought it back paid <b className="num">4.72 bps</b>. A different
          definition (against the exchange price, not μ), shown because it is the result that goes against the design.
        </p>
      </div>
    </section>
  );
}

function MuSigmaChart({ a }: { a: Analytics }) {
  const pts = [...a.remeasures].reverse();
  if (pts.length < 2) return null;
  const W = 1040;
  const H = 240;
  const t0 = pts[0].time;
  const t1 = pts[pts.length - 1].time;
  const prices = pts.map((p) => displayPrice(p.mu));
  const sig = pts.map((p) => p.sigma * Math.sqrt(60) * 1e4); // bps per minute
  const pMin = Math.min(...prices);
  const pMax = Math.max(...prices);
  const sMax = Math.max(...sig) * 1.15;
  // Re-measures are evenly spaced (they cluster in time on a quiet testnet); dates label the ends.
  const idx = new Map(pts.map((p, i) => [p.time, i]));
  const x = (t: number) => 64 + ((idx.get(t) ?? 0) / Math.max(1, pts.length - 1)) * (W - 128);
  const yP = (v: number) => 20 + (1 - (v - pMin) / Math.max(1e-9, pMax - pMin)) * (H - 70);
  const yS = (v: number) => 20 + (1 - v / sMax) * (H - 70);
  const step = (ys: number[]) =>
    pts.map((p, i) => `${i ? `H${x(p.time).toFixed(1)}V` : `M${x(p.time).toFixed(1)} `}${ys[i].toFixed(1)}`).join("");
  return (
    <section className="panel chart-panel" aria-labelledby="mu-title">
      <h2 id="mu-title">Every re-measure: the measured price μ and the volatility σ</h2>
      <svg viewBox={`0 0 ${W} ${H}`} className="musig" role="img" aria-label="Measured price and volatility at each re-measure over time">
        <path d={step(prices.map(yP))} className="mu-line" />
        <path d={step(sig.map(yS))} className="sig-line" />
        {pts.map((p, i) => (
          <circle key={p.tx + i} cx={x(p.time)} cy={yP(prices[i])} r={3} className="mu-dot" />
        ))}
        <text x={48} y={H - 24}>{new Date(t0 * 1000).toLocaleDateString("en-GB")}</text>
        <text x={W - 48} y={H - 24} textAnchor="end">{new Date(t1 * 1000).toLocaleDateString("en-GB")}</text>
        <text x={8} y={yP(pMax) + 4}>{fmt(pMax, 0)}</text>
        <text x={8} y={yP(pMin) + 4}>{fmt(pMin, 0)}</text>
      </svg>
      <p className="legend-row">
        <span><i className="k-mu" /> μ, USDC per WETH</span>
        <span><i className="k-sig" /> σ, bps per minute (max {fmt(sMax / 1.15, 2)})</span>
      </p>
    </section>
  );
}

export default function AnalyticsPage() {
  const { data: a, isLoading, isError, dataUpdatedAt } = useAnalytics();
  const now = useNow();
  const age = dataUpdatedAt ? Math.max(0, now - Math.floor(dataUpdatedAt / 1000)) : null;

  return (
    <main className="dash analytics">
      <header className="dash-head">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="dash-sub">
            The USDC/WETH Pawtom pool on Unichain Sepolia, from its full on-chain history.{" "}
            {age !== null ? <span className="num">Data {age} s old.</span> : null}
          </p>
        </div>
      </header>

      {isLoading ? (
        <section className="tiles">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="tile">
              <span className="skeleton" />
              <span className="skeleton" />
            </div>
          ))}
        </section>
      ) : isError || !a ? (
        <p className="panel-empty">Could not read the pool's history from Blockscout. It retries on its own.</p>
      ) : (
        <>
          <Tiles a={a} />
          <DirectionChart a={a} />
          <MuSigmaChart a={a} />
          <div className="two-col">
            <section className="panel" aria-labelledby="big-title">
              <h2 id="big-title">Largest charges</h2>
              <div className="table-wrap scroll-mask">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th className="n">Charge</th>
                      <th className="n">Swap size</th>
                      <th>Tx</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...a.swaps]
                      .filter((s) => s.chargeUsdc > 0)
                      .sort((x, y) => y.chargeUsdc - x.chargeUsdc)
                      .slice(0, 10)
                      .map((s) => (
                        <tr key={s.tx}>
                          <td className="num">{when(s.time)}</td>
                          <td className="num charge-cell" style={{ color: "var(--lp)", fontWeight: 600 }}>
                            {usdc(s.chargeUsdc)}
                          </td>
                          <td className="num">{fmt(s.volumeUsdc, 2)} USDC</td>
                          <td>
                            <a href={`${EXPLORER}/tx/${s.tx}`} target="_blank" rel="noreferrer" className="mono tx-link">
                              {short(s.tx)}
                            </a>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="panel" aria-labelledby="re-title">
              <h2 id="re-title">Recent re-measures</h2>
              <div className="table-wrap scroll-mask">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th className="n">μ</th>
                      <th className="n">σ per min</th>
                      <th className="n">Window</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.remeasures.slice(0, 12).map((r, i) => (
                      <tr key={r.tx + i}>
                        <td className="num">{when(r.time)}</td>
                        <td className="num">{fmt(displayPrice(r.mu), 2)}</td>
                        <td className="num">{fmt(r.sigma * Math.sqrt(60) * 1e4, 2)} bps</td>
                        <td className="num">{r.interval} s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <p className="panel-foot">
            Values are in test tokens, which have no market value. Read from Blockscout until the indexer ships. Your own
            swaps and positions are on your dashboard.
          </p>
        </>
      )}
    </main>
  );
}
