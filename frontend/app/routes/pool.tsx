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
import { EarningsChart } from "../components/pool/EarningsChart";
import { LoadError } from "../components/LoadError";
import { useAnalytics } from "../lib/analytics";
import { PoolStats } from "../components/pool/PoolStats";

export const meta = () => [{ title: "Pool on Pawtom" }];

// Laid out like a pool page on Uniswap or Orca, for the people who provide liquidity: the pair and its actions across
// the top; your positions, then what LPs have earned over time, in the main column; the pool's numbers and how LPs
// earn in a side column of about the same height that stays in view. (Price history and the trade tape live on
// Analytics and Swap, and the contract addresses in the footer, so none is repeated here.)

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

/** What LPs have earned so far: the LP fee on every swap, and the Pawtom charges on top. */
function Earnings() {
  const { data: pool } = usePool();
  const { data: a, isError, failureCount, refetch } = useAnalytics();
  return (
    <section className="panel" aria-labelledby="earn-chart-title">
      <header className="panel-head">
        <h2 id="earn-chart-title">Paid to LPs</h2>
        <Link to="/analytics" className="text-link" viewTransition>
          Analytics
        </Link>
      </header>
      {!a && (isError || failureCount > 0) ? (
        <LoadError what="the pool’s history from Blockscout" onRetry={() => refetch({ cancelRefetch: true })} />
      ) : a ? (
        <EarningsChart swaps={a.swaps} fee={pool?.fee ?? 0.00045} />
      ) : (
        <div className="map-skeleton skeleton" />
      )}
    </section>
  );
}

/** The side column: the pool's numbers and how LPs earn, short enough to stay in view the whole way down. (The
    contract and token addresses are in the site footer.) */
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
          Every swap pays the 4.5 bps LP fee. A swap that keeps pushing the price the way the last block moved it, or that
          bids to be first in a block, also pays a Pawtom charge, and that goes to LPs whose range holds the price, in
          proportion to their liquidity.
        </p>
        <Link to="/docs/mechanism" className="text-link" viewTransition>
          How the charge works
        </Link>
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
        <section className="panel" aria-labelledby="yours-title">
          <header className="panel-head">
            <h2 id="yours-title">Your positions</h2>
          </header>
          <Positions />
        </section>
        <Earnings />
      </div>
    </main>
  );
}
