import "../styles/pool.css";
import "../styles/analytics.css";

import { Link } from "react-router";
import { useAccount } from "wagmi";
import { PawtomEmpty } from "../components/art/Scenes";
import { useConnect } from "../components/wallet/Providers";
import { useMyPositions } from "../lib/dashboard";
import { PositionRow, PositionSkeleton } from "../components/pool/PositionRow";
import { usePool } from "../lib/usePool";
import { TokenIcon } from "../components/TokenIcon";
import { useAnalytics } from "../lib/analytics";
import { ADDR, EXPLORER, USDC, WETH } from "../lib/contracts";
import { PriceChart } from "../components/analytics/PriceChart";
import { PoolActivity } from "../components/pool/PoolActivity";
import { PoolStats } from "../components/pool/PoolStats";
import { LoadError } from "../components/LoadError";

export const meta = () => [{ title: "Pool on Pawtom" }];

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const CONTRACTS: [string, string][] = [
  ["Pawtom hook", ADDR.hook],
  ["Pool manager", ADDR.poolManager],
  ["USDC (test)", USDC.address],
  ["WETH (test)", WETH.address],
];

// Laid out like a pool page on Uniswap or Orca: the pair and its actions across the top; the price chart, your
// positions and the pool's transactions in the main column; the numbers, how LPs earn and the contracts in a side
// column that stays in view.

function PoolHeader() {
  return (
    <header className="pp-header">
      <div className="pool-line">
        <span className="pair-marks" aria-hidden>
          <TokenIcon symbol="USDC" />
          <TokenIcon symbol="WETH" />
        </span>
        <div>
          <h1 id="pool-title">USDC / WETH</h1>
          <p className="pool-sub">The Pawtom pool on Unichain Sepolia. Test tokens, no market value.</p>
        </div>
      </div>
      <div className="pf-actions">
        <Link to="/swap" className="btn" viewTransition>
          Swap
        </Link>
        <Link to="/pool/new" className="btn btn-primary pool-cta" viewTransition>
          New position
        </Link>
      </div>
    </header>
  );
}

function PriceHistory() {
  const { data: a, isError, failureCount, refetch } = useAnalytics();
  const { data: pool } = usePool();
  return (
    <section className="panel chart-panel" aria-labelledby="pool-price-title">
      <header className="panel-head">
        <h2 id="pool-price-title">Price and measured price μ</h2>
        <Link to="/analytics" className="text-link" viewTransition>
          Analytics
        </Link>
      </header>
      {!a && (isError || failureCount > 0) ? (
        <LoadError what="the pool’s history from Blockscout" onRetry={() => refetch({ cancelRefetch: true })} />
      ) : a ? (
        <PriceChart swaps={a.swaps} remeasures={a.remeasures} z={pool?.z ?? 0.00045} height={260} />
      ) : (
        <div className="map-skeleton skeleton" />
      )}
    </section>
  );
}

function PoolSide() {
  return (
    <aside className="pp-aside" aria-label="About this pool">
      <section className="panel" aria-labelledby="stats-title">
        <h2 id="stats-title">Pool stats</h2>
        <PoolStats />
      </section>
      <section className="panel" aria-labelledby="earn-title">
        <h2 id="earn-title">How LPs earn here</h2>
        <p className="side-copy">
          Every swap pays the 4.5 bps LP fee. A swap that drags the price away from the measured price μ also pays a
          Pawtom charge, and that goes to LPs whose range holds the price, in proportion to their liquidity.
        </p>
        <Link to="/docs/mechanism" className="text-link" viewTransition>
          How the charge works
        </Link>
      </section>
      <section className="panel" aria-labelledby="contracts-title">
        <h2 id="contracts-title">Contracts</h2>
        <dl className="stat-list">
          {CONTRACTS.map(([k, v]) => (
            <div key={k} className="row">
              <dt>{k}</dt>
              <dd>
                <a href={`${EXPLORER}/address/${v}`} target="_blank" rel="noreferrer" className="mono tx-link">
                  {short(v)}
                </a>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </aside>
  );
}

function Positions() {
  const { address, isConnected } = useAccount();
  const { connect } = useConnect();
  const { data: pool } = usePool();
  const q = useMyPositions(address ?? null, pool?.tick, pool?.liquidity);

  if (!isConnected)
    return (
      <section className="positions-empty">
        <PawtomEmpty size={160} />
        <h2>Your positions appear here</h2>
        <p>Positions you open earn the LP fee plus every Pawtom charge while the price is inside your range.</p>
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={() => connect()}>
            Connect a wallet
          </button>
          <Link to="/pool/new" className="btn" viewTransition>
            Explore a new position
          </Link>
        </div>
      </section>
    );
  if (q.isLoading || !pool) return <PositionSkeleton />;
  const rows = q.data ?? [];
  if (!rows.length)
    return (
      <section className="positions-empty">
        <PawtomEmpty size={160} />
        <h2>No positions yet</h2>
        <p>Choose a price range and deposit USDC and WETH. You earn while the price is inside it.</p>
        <Link to="/pool/new" className="btn btn-primary" viewTransition>
          New position
        </Link>
      </section>
    );
  return (
    <ul className="pos-list" aria-label="Your positions">
      {rows.map((p) => (
        <PositionRow key={p.tokenId.toString()} p={p} pool={pool} owner={address!} />
      ))}
    </ul>
  );
}

export default function PoolPage() {
  return (
    <main id="main" className="pool-page pp-layout" aria-labelledby="pool-title">
      <PoolHeader />
      <PoolSide />
      <div className="pp-main">
        <PriceHistory />
        <section className="panel" aria-labelledby="yours-title">
          <header className="panel-head">
            <h2 id="yours-title">Your positions</h2>
          </header>
          <Positions />
        </section>
        <section className="panel" aria-labelledby="tx-title">
          <header className="panel-head">
            <h2 id="tx-title">Transactions</h2>
          </header>
          <PoolActivity limit={50} label="Swaps through the pool" />
        </section>
      </div>
    </main>
  );
}
