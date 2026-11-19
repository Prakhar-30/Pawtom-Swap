import { Link } from "react-router";
import type { PoolSnapshot } from "../../lib/chain";
import type { MyPosition } from "../../lib/dashboard";
import { amountsForLiquidity, sqrtFromX96 } from "../../lib/liquidity";
import { priceRangeForTicks } from "../../lib/pool";
import { formatAmount } from "../../lib/quote";

const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** One liquidity position: its price range, what it holds now, whether it earns, and its share of each charge. */
export function PositionRow({ p, pool }: { p: MyPosition; pool: PoolSnapshot }) {
  const r = priceRangeForTicks(p.tickLower, p.tickUpper);
  const amt = amountsForLiquidity(sqrtFromX96(pool.sqrtPriceX96), p.tickLower, p.tickUpper, Number(p.liquidity));
  return (
    <li>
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
        <span className="pos-id">#{p.tokenId.toString()}</span>
      </Link>
    </li>
  );
}

export function PositionSkeleton({ n = 2 }: { n?: number }) {
  return (
    <div className="pos-list" aria-busy="true" aria-label="Loading positions">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="pos-row">
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      ))}
    </div>
  );
}
