import "../styles/pool.css";

import { Link } from "react-router";
import { useAccount } from "wagmi";
import { PawtomEmpty } from "../components/art/Scenes";
import { useConnect } from "../components/wallet/Providers";
import { displayPrice } from "../lib/chain";
import { useMyPositions } from "../lib/dashboard";
import { amountsForLiquidity, sqrtFromX96 } from "../lib/liquidity";
import { priceRangeForTicks } from "../lib/pool";
import { formatAmount } from "../lib/quote";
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
  if (q.isLoading || !pool)
    return (
      <div className="pos-list">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="pos-row">
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        ))}
      </div>
    );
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
  const sqrtP = sqrtFromX96(pool.sqrtPriceX96);
  return (
    <ul className="pos-list" aria-label="Your positions">
      {rows.map((p) => {
        const r = priceRangeForTicks(p.tickLower, p.tickUpper);
        const amt = amountsForLiquidity(sqrtP, p.tickLower, p.tickUpper, Number(p.liquidity));
        return (
          <li key={p.tokenId.toString()}>
            <Link to={`/pool/${p.tokenId}`} className="pos-row" viewTransition>
              <span className="pos-main">
                <span className="pos-range num">
                  {fmtP(r.min)} to {fmtP(r.max)} <span className="pos-unit">USDC per WETH</span>
                </span>
                <span className="pos-amounts num">
                  {formatAmount(BigInt(Math.floor(amt.amount0)), 6, 2)} USDC and {formatAmount(BigInt(Math.floor(amt.amount1)), 18, 5)} WETH
                </span>
              </span>
              <span className="status-pill" data-in={p.inRange || undefined}>
                <i aria-hidden /> {p.inRange ? "In range" : "Out of range"}
              </span>
              <span className="num pos-share">{p.inRange ? `${(p.share * 100).toFixed(p.share < 0.01 ? 3 : 1)}% of each charge` : "Earning nothing now"}</span>
              <span className="pos-id mono">#{p.tokenId.toString()}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function PoolPage() {
  return (
    <main className="pool-page">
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
