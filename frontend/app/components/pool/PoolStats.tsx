import { Link } from "react-router";
import { displayMoveBps, displayPrice, measurementStatus } from "../../lib/chain";
import { useAnalytics } from "../../lib/analytics";
import { useNow, usePool } from "../../lib/usePool";

// The pool at a glance, as a vertical list: the live price, the last measured move and how long it still counts, what
// LPs have been paid. The side column on Pool, and the card under the swap form on Swap.

const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: 2 });
const fmt = (v: number, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export function PoolStats({ links = false }: { links?: boolean }) {
  const { data: pool } = usePool();
  const { data: an } = useAnalytics();
  const now = useNow();
  const ms = pool ? measurementStatus(pool, now) : null;
  const move = pool ? displayMoveBps(pool.delta) : 0;
  const rows: [string, string | null, boolean?][] = [
    ["Price", pool ? `${fmtP(displayPrice(pool.u))} USDC` : null],
    ["Last measured move", pool && ms ? (ms.fresh ? `${move > 0 ? "+" : ""}${fmt(move, 2)} bps` : "None in the last minute") : null],
    ["Counts for", pool && ms ? (ms.fresh ? `${Math.ceil(ms.expiresIn)} s more` : "—") : null],
    ["LP fee", pool ? `${fmt(pool.fee * 1e4, 1)} bps` : null],
    ["Momentum charge", pool ? `0 to ${fmt(pool.cap * 1e4, 0)} bps` : null],
    ["Priority charge", pool ? `above ${fmt(Number(pool.priorityFloor) / 1e9, 1)} gwei tips` : null],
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
