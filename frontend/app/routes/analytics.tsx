import "../styles/pool.css";
import "../styles/analytics.css";

import { PriceChart, SigmaChart } from "../components/analytics/PriceChart";
import { LoadError } from "../components/LoadError";
import { EXPLORER } from "../lib/contracts";
import { displayPrice } from "../lib/chain";
import { summarize, useAnalytics, type PoolSwap, type Remeasure } from "../lib/analytics";
import { useNow, usePool } from "../lib/usePool";
import { TokenIcon } from "../components/TokenIcon";
import { useUrlState } from "../lib/urlState";

export const meta = () => [{ title: "Analytics on Pawtom" }];

const fmt = (v: number, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const when = (t: number) =>
  new Date(t * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const usdc = (v: number) => (v > 0 && v < 0.0001 ? "under 0.0001 USDC" : `${fmt(v, 4)} USDC`);

function DirectionChart({ byDirection }: { byDirection: ReturnType<typeof summarize>["byDirection"] }) {
  // Charge per 1,000 test USDC traded, for swaps moving the price away from μ vs back toward it.
  const rows = (["away", "toward"] as const).map((k) => {
    const d = byDirection[k];
    return { k, per: d.volumeUsdc > 0 ? (d.chargeUsdc / d.volumeUsdc) * 1000 : 0, count: d.count, vol: d.volumeUsdc };
  });
  const max = Math.max(0.0001, ...rows.map((r) => r.per));
  return (
    <section className="panel" aria-labelledby="who-title">
      <h2 id="who-title">Who pays: moves away from μ pay, moves back toward it don’t</h2>
      <div className="bars">
        {rows.map((r) => (
          <div key={r.k} className="bar-row" data-kind={r.k}>
            <span className="bar-label">{r.k === "away" ? "Away from μ" : "Toward μ"}</span>
            <span className="bar-track">
              <span className="bar-fill" style={{ transform: `translateX(${(r.per / max) * 100 - 100}%)` }} />
            </span>
            <span className="bar-value num">
              {fmt(r.per, 3)} per 1,000 USDC <span className="bar-sub">({r.count} swaps, {fmt(r.vol, 0)} USDC)</span>
            </span>
          </div>
        ))}
      </div>
      <p className="panel-foot">
        Testnet, live: a swap counts as “away” when it ends farther from the μ in force than it started. By design only moves away from μ pay. A charge per 1,000 USDC traded, valued at each swap’s price.
      </p>
      <div className="reference">
        <h3>For comparison: real flow on Unichain mainnet</h3>
        <p>
          Over three days of the live ETH/USDC pool, re-priced with Pawtom, swaps that moved the price away from Binance’s paid{" "}
          <b className="num">10.23 bps</b> per dollar; swaps that moved it back paid <b className="num">4.72 bps</b>. That uses a different
          definition (distance from the exchange price, not from μ), and it’s here because it cuts against the design.
        </p>
      </div>
    </section>
  );
}

const RANGES = [
  ["24h", 86_400],
  ["7d", 7 * 86_400],
  ["All", Infinity],
] as const;

function LargestCharges({ swaps }: { swaps: PoolSwap[] }) {
  const rows = swaps.filter((s) => s.chargeUsdc > 0).sort((x, y) => y.chargeUsdc - x.chargeUsdc).slice(0, 10);
  if (!rows.length) return <p className="panel-empty">No charged swaps in this range: every swap stayed inside the dead zone.</p>;
  return (
    <div className="table-wrap scroll-mask-x">
      <table className="table">
        <thead>
          <tr>
            <th>Time</th>
            <th className="n">Charge to LPs</th>
            <th className="n">Swap size</th>
            <th>Tx</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => (
            <tr key={`${s.tx}-${i}`} data-charged>
              <td className="num">{when(s.time)}</td>
              <td className="num charge-cell">{usdc(s.chargeUsdc)}</td>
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
  );
}

function RemeasureTable({ remeasures }: { remeasures: Remeasure[] }) {
  if (!remeasures.length) return <p className="panel-empty">No re-measures in this range.</p>;
  return (
    <div className="table-wrap scroll-mask-x">
      <table className="table">
        <thead>
          <tr>
            <th>Time</th>
            <th className="n">μ, USDC per WETH</th>
            <th className="n">σ per minute</th>
            <th className="n">Window</th>
          </tr>
        </thead>
        <tbody>
          {remeasures.slice(0, 20).map((r, i) => (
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
  );
}

/** "Updated N s ago" ticks on its own, so the page and its charts don't re-render every second. */
function DataAge({ updatedAt, refreshing }: { updatedAt: number; refreshing: boolean }) {
  const now = useNow();
  const age = updatedAt ? Math.max(0, now - Math.floor(updatedAt / 1000)) : null;
  return (
    <span className="filter-age num" aria-live="polite">
      {refreshing ? "Refreshing…" : age !== null ? `Updated ${age} s ago` : ""}
    </span>
  );
}

export default function AnalyticsPage() {
  const { data: a, isLoading, isError, isFetching, dataUpdatedAt, refetch, failureCount } = useAnalytics();
  // Say so after the first failed read, while the automatic retries continue.
  const failed = !a && (isError || failureCount > 0);
  const { data: pool } = usePool();
  // The range is anchored to when the data was read, not to a ticking clock.
  const now = Math.floor((dataUpdatedAt || Date.now()) / 1000);
  const [range, setRange] = useUrlState("range", "All", ["24h", "7d", "All"] as const);
  const span = RANGES.find((r) => r[0] === range)![1];
  const from = now - span;
  const swaps = a ? a.swaps.filter((s) => s.time >= from) : [];
  const remeasures = a ? a.remeasures.filter((r) => r.time >= from) : [];
  const sum = summarize(swaps);
  const avgBps = sum.totals.volumeUsdc > 0 ? (sum.totals.chargeUsdc / sum.totals.volumeUsdc) * 1e4 : 0;
  const facts: [string, string][] = [
    ["Charged swaps", `${sum.totals.charged} of ${sum.totals.swaps.toLocaleString("en-US")}`],
    ["Paid to LPs", `${fmt(sum.totals.chargeUsdc)} USDC`],
    ["Volume", `${fmt(sum.totals.volumeUsdc, 0)} USDC`],
    ["Average charge", `${fmt(avgBps, 1)} bps`],
  ];

  // Laid out like an analytics page on Uniswap or DefiLlama: the pair with its range control, headline tiles, the main
  // chart full width, then the secondary charts and tables side by side, all visible at once rather than behind tabs.
  return (
    <main id="main" className="dash analytics" aria-labelledby="an-title">
      <header className="an-header">
        <div className="pool-line">
          <span className="pair-marks" aria-hidden>
            <TokenIcon symbol="USDC" />
            <TokenIcon symbol="WETH" />
          </span>
          <div>
            <h1 id="an-title">USDC / WETH analytics</h1>
            <p className="pool-sub">From the pool’s full on-chain history on Unichain Sepolia. Test tokens, no market value.</p>
          </div>
        </div>
        <div className="an-controls">
          <DataAge updatedAt={dataUpdatedAt} refreshing={isFetching && !!a} />
          <div className="seg seg-compact seg-3" role="radiogroup" aria-label="Time range">
            {RANGES.map(([k]) => (
              <button key={k} type="button" role="radio" aria-checked={range === k} className="seg-btn" data-on={range === k || undefined} onClick={() => setRange(k)}>
                {k}
              </button>
            ))}
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="kpis" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className="kpi skeleton" />
          ))}
        </div>
      ) : a ? (
        <dl className="kpis" data-stale={(isFetching && !!a) || undefined} aria-label="Summary for this range">
          {facts.map(([k, v]) => (
            <div key={k} className="kpi" data-lp={k === "Paid to LPs" || undefined}>
              <dt>{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {failed ? (
        <LoadError what="the pool’s history from Blockscout" onRetry={() => refetch({ cancelRefetch: true })} />
      ) : (
        <>
          <section className="panel chart-panel" aria-labelledby="price-title" data-stale={(isFetching && !!a) || undefined}>
            <h2 id="price-title">Price after every swap, against the measured price μ</h2>
            {a ? <PriceChart swaps={swaps} remeasures={a.remeasures} z={pool?.z ?? 0.00045} /> : <div className="map-skeleton skeleton" />}
          </section>

          {a ? (
            <>
              <div className="an-grid">
                <DirectionChart byDirection={sum.byDirection} />
                <section className="panel" aria-labelledby="sigma-title">
                  <h2 id="sigma-title">Volatility σ at each re-measure</h2>
                  <SigmaChart remeasures={remeasures} />
                  <p className="panel-foot">σ sets the width of the charge curve: w = σ√T. Calmer markets mean a narrower curve, so smaller moves start paying.</p>
                </section>
              </div>
              <div className="an-grid">
                <section className="panel" aria-labelledby="big-title">
                  <h2 id="big-title">Largest charges</h2>
                  <LargestCharges swaps={swaps} />
                </section>
                <section className="panel" aria-labelledby="log-title">
                  <h2 id="log-title">Re-measures</h2>
                  <RemeasureTable remeasures={remeasures} />
                </section>
              </div>
            </>
          ) : null}
        </>
      )}
    </main>
  );
}
