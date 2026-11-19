import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import type { PoolSnapshot } from "../../lib/chain";
import type { MyPosition } from "../../lib/dashboard";
import { amountsForLiquidity, sqrtFromX96 } from "../../lib/liquidity";
import { priceRangeForTicks, type Position } from "../../lib/pool";
import { formatAmount } from "../../lib/quote";

const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** One liquidity position: its price range, what it holds now, whether it earns, and its share of each charge. */
export function PositionRow({ p, pool, owner }: { p: MyPosition; pool: PoolSnapshot; owner: `0x${string}` }) {
  const qc = useQueryClient();
  const r = priceRangeForTicks(p.tickLower, p.tickUpper);
  const amt = amountsForLiquidity(sqrtFromX96(pool.sqrtPriceX96), p.tickLower, p.tickUpper, Number(p.liquidity));
  return (
    <li>
      <Link
        to={`/pool/${p.tokenId}`}
        className="pos-row"
        viewTransition
        onClick={() => {
          // Seed the position page from this row, so it renders at once (and its heading exists for the shared
          // transition); marked stale, so the page still re-reads the chain immediately.
          const key = ["position", p.tokenId.toString()];
          if (!qc.getQueryData(key)) {
            const seed: Position = { tokenId: p.tokenId, owner, lower: p.tickLower, upper: p.tickUpper, liquidity: p.liquidity, pawtom: true };
            qc.setQueryData(key, seed, { updatedAt: 0 });
          }
        }}
      >
        <span className="pos-main">
          <span className="pos-range num" style={{ viewTransitionName: `pos-${p.tokenId}` }}>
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
