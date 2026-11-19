import "../styles/tx.css";

import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { USDC, WETH } from "../lib/contracts";
import { formatAmount, getQuote, rateBps } from "../lib/quote";
import { usePool } from "../lib/usePool";

// The product's own review step, with a live quote from the pool: what anyone sees before signing a swap. Same
// classes as the review sheet, so it is the real interface, not a picture of one. Nothing here can be sent.

const AMOUNT = 2_500n * 10n ** 6n; // 2,500 test USDC: usually enough to leave the dead zone and show a charge
const SLIP = 0.005;

export function ReviewPreview() {
  const { data: pool } = usePool();
  const q = useQuery({
    queryKey: ["preview-quote", pool?.block.toString()],
    queryFn: () => getQuote({ tokenIn: USDC, tokenOut: WETH, amount: AMOUNT, exactIn: true }, pool!, Math.floor(Date.now() / 1000)),
    enabled: !!pool,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const quote = q.data;
  const minOut = quote ? (quote.amountOut * BigInt(Math.round((1 - SLIP) * 1e6))) / 1_000_000n : 0n;
  const v = (s: string | undefined) => s ?? <span className="skeleton" />;

  return (
    <section className="preview" aria-labelledby="preview-title">
      <div className="preview-copy">
        <h2 id="preview-title">Every swap shows its charge before you sign</h2>
        <p>
          This is the review step, quoted live from the pool for 2,500 test USDC. The charge has its own line, so you know what goes to LPs before
          your wallet asks.
        </p>
        <Link to="/swap?in=USDC&amount=2500" className="btn" viewTransition>
          Try your own amount
        </Link>
      </div>
      <div className="preview-sheet" aria-live="polite">
        <div className="tx-review">
          <div className="review-big">
            <span className="rb-label">You pay</span>
            <span className="rb-value num">2,500 USDC</span>
          </div>
          <div className="review-big">
            <span className="rb-label">You receive</span>
            <span className="rb-value num">{v(quote && `${formatAmount(quote.amountOut, WETH.decimals)} WETH`)}</span>
          </div>
          <div className="review-row" data-strong={quote && quote.rate > 0 ? true : undefined}>
            <span>Pawtom charge</span>
            <span className="num">
              {v(
                quote &&
                  (quote.rate > 0
                    ? `${formatAmount(quote.charge, WETH.decimals)}\u00a0WETH to LPs (${rateBps(quote.rate).toFixed(1)}\u00a0bps)`
                    : "None, inside the dead zone"),
              )}
            </span>
          </div>
          <div className="review-row">
            <span>LP fee</span>
            <span className="num">4.5 bps</span>
          </div>
          <div className="review-row">
            <span>Price impact</span>
            <span className="num">{v(quote && `${(quote.impact * 100).toFixed(2)}%`)}</span>
          </div>
          <div className="review-row">
            <span>Minimum received</span>
            <span className="num">{v(quote && `${formatAmount(minOut, WETH.decimals)} WETH`)}</span>
          </div>
        </div>
        <p className="preview-block num">{pool ? `Quoted at block ${pool.block.toString()}` : "Reading the pool…"}</p>
      </div>
    </section>
  );
}
