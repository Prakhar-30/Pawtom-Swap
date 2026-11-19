import "../styles/pool.css";

import { Link } from "react-router";
import { useAccount } from "wagmi";
import { PawtomEmpty } from "../components/art/Scenes";
import { useConnect } from "../components/wallet/Providers";
import { displayPrice } from "../lib/chain";
import { useMyPositions } from "../lib/dashboard";
import { PositionRow, PositionSkeleton } from "../components/pool/PositionRow";
import { usePool } from "../lib/usePool";
import { useAnalytics } from "../lib/analytics";

export const meta = () => [{ title: "Pool on Pawtom" }];

const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: 2 });

function PoolHeader() {
  const { data: pool } = usePool();
  const { data: an } = useAnalytics();
  const facts: [string, string][] = pool
    ? [
        ["Price", `${fmtP(displayPrice(pool.u))} USDC per WETH`],
        ["Measured price μ", fmtP(displayPrice(pool.mu))],
        ["LP fee", "4.5 bps"],
        ["Pawtom charge", "up to 40 bps, to in-range LPs"],
        ["Charges paid to LPs", an ? `${an.totals.chargeUsdc.toFixed(2)} test USDC` : "…"],
      ]
    : [];
  return (
    <section className="pool-card" aria-labelledby="pool-title">
      <div className="pool-card-head">
        <div className="pair-marks" aria-hidden>
          <span className="token-mark token-usdc">U</span>
          <span className="token-mark token-weth">W</span>
        </div>
        <div>
          <h1 id="pool-title">USDC / WETH</h1>
          <p className="pool-sub">The Pawtom pool on Unichain Sepolia. LPs earn the 4.5 bps fee plus every Pawtom charge while in range.</p>
        </div>
        <Link to="/pool/new" className="btn btn-primary pool-cta" viewTransition>
          New position
        </Link>
      </div>
      {pool ? (
        <dl className="pool-facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="pool-facts">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="skeleton" />
          ))}
        </div>
      )}
    </section>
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
        <PositionRow key={p.tokenId.toString()} p={p} pool={pool} />
      ))}
    </ul>
  );
}

export default function PoolPage() {
  return (
    <main id="main" className="pool-page">
      <PoolHeader />
      <section className="panel" aria-labelledby="yours-title">
        <header className="panel-head">
          <h2 id="yours-title">Your positions</h2>
        </header>
        <Positions />
      </section>
    </main>
  );
}
