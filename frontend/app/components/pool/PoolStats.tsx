import { Link } from "react-router";
import { displayPrice } from "../../lib/chain";
import { useAnalytics } from "../../lib/analytics";
import { useNow, usePool } from "../../lib/usePool";

// The pool at a glance, as a vertical list: the live price, the measured price μ and its window, what LPs have been
// paid. The side column on Pool, and the card under the swap form on Swap.

const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: 2 });
const fmt = (v: number, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export function PoolStats({ links = false }: { links?: boolean }) {
  const { data: pool } = usePool();
  const { data: an } = useAnalytics();
  const now = useNow();
  const left = pool ? Math.max(0, pool.lastCollapse + pool.interval - now) : 0;
  const rows: [string, string | null, boolean?][] = [
    ["Price", pool ? `${fmtP(displayPrice(pool.u))} USDC` : null],
    ["Measured price μ", pool ? `${fmtP(displayPrice(pool.mu))} USDC` : null],
    ["Re-measured", pool ? (left === 0 ? "On the next swap" : `In ${left} s`) : null],
    ["LP fee", pool ? `${fmt(pool.fee * 1e4, 1)} bps` : null],
    ["Pawtom charge", pool ? `0 to ${fmt(pool.cap * 1e4, 0)} bps` : null],
    ["Paid to LPs", an ? `${fmt(an.totals.chargeUsdc)} USDC` : null, true],
    ["Volume", an ? `${fmt(an.totals.volumeUsdc, 0)} USDC` : null],
    ["Charged swaps", an ? `${an.totals.charged} of ${an.totals.swaps.toLocaleString("en-US")}` : null],
  ];
  return (
    <>
      <dl className="stat-list">
        {rows.map(([k, v, lp]) => (
          <div key={k} className="row" data-lp={lp || undefined}>
            <dt>{k}</dt>
            <dd className="num">{v ?? <span className="skeleton skeleton-text" />}</dd>
          </div>
        ))}
      </dl>
      {links ? (
        <div className="stat-links">
          <Link to="/analytics" className="text-link" viewTransition>
            Pool analytics
          </Link>
          <Link to="/pool/new" className="text-link" viewTransition>
            Provide liquidity
          </Link>
        </div>
      ) : null}
    </>
  );
}
