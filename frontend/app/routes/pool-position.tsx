import "../styles/pool.css";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { useAccount, useSendTransaction } from "wagmi";
import { Deposit } from "../components/pool/Deposit";
import { RangeChart } from "../components/pool/RangeChart";
import { ReviewRow, TxSheet } from "../components/tx/TxSheet";
import { PawtomEmpty } from "../components/art/Scenes";
import { EXPLORER, unichainSepolia } from "../lib/contracts";
import { displayPrice } from "../lib/chain";
import { POSITION_MANAGER, amountsForLiquidity, burnCalldata, decreaseCalldata, sqrtFromX96 } from "../lib/liquidity";
import { priceRangeForTicks, useLiquidityBands, usePosition } from "../lib/pool";
import { formatAmount } from "../lib/quote";
import { usePool } from "../lib/usePool";
import { noteOwnWrite } from "../lib/supabase";

export const meta = ({ params }: { params: { id?: string } }) => [{ title: `Position #${params.id} on Pawtom` }];

const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: 2 });

export default function PositionPage() {
  const { id = "" } = useParams();
  const tokenId = /^\d+$/.test(id) ? BigInt(id) : null;
  const { data: pos, isLoading } = usePosition(tokenId);
  const { data: pool } = usePool();
  const bandsQ = useLiquidityBands();
  const bands = bandsQ.data ?? [];
  const bandStatus = bandsQ.data ? "ready" : bandsQ.isError || bandsQ.failureCount > 0 ? "error" : "loading";
  const { address } = useAccount();
  const { sendTransactionAsync } = useSendTransaction();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<null | "collect" | "remove">(null);
  const [pct, setPct] = useState(50);
  const [adding, setAdding] = useState(false);

  if (tokenId === null || (!isLoading && !pos))
    return (
      <main id="main" className="pool-page">
        <section className="positions-empty">
          <PawtomEmpty size={160} />
          <h2>No such position</h2>
          <p>It may have been closed, or the number is wrong.</p>
          <Link viewTransition to="/pool" className="btn btn-primary">
            Back to Pool
          </Link>
        </section>
      </main>
    );
  if (!pos || !pool)
    return (
      <main id="main" className="pool-page">
        <div className="skeleton" style={{ height: 320, width: "100%" }} />
      </main>
    );

  const r = priceRangeForTicks(pos.lower, pos.upper);
  const sqrtP = sqrtFromX96(pool.sqrtPriceX96);
  const amt = amountsForLiquidity(sqrtP, pos.lower, pos.upper, Number(pos.liquidity));
  const inRange = pool.tick >= pos.lower && pool.tick < pos.upper;
  const share = inRange && pool.liquidity > 0n ? Number(pos.liquidity) / Number(pool.liquidity) : 0;
  const mine = address?.toLowerCase() === pos.owner.toLowerCase();
  const now = displayPrice(pool.u);
  const removeL = (pos.liquidity * BigInt(pct)) / 100n;
  const done = () => {
    qc.invalidateQueries({ queryKey: ["position"] });
    qc.invalidateQueries({ queryKey: ["myPositions"] });
    noteOwnWrite(); // read the new liquidity from the chain until the index has it
    qc.invalidateQueries({ queryKey: ["bands"] });
  };
  const send = (data: `0x${string}`) => sendTransactionAsync({ to: POSITION_MANAGER, data, chainId: unichainSepolia.id, gas: 1_200_000n });

  return (
    <main id="main" className="pool-page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link viewTransition to="/pool">Pool</Link>
        <span aria-hidden>/</span>
        <span>Position #{pos.tokenId.toString()}</span>
      </nav>
      <header className="pp-head">
        <div>
          {/* The same name as the row it came from: the range travels from the list into this heading. */}
          <h1 className="num" style={{ viewTransitionName: `pos-${pos.tokenId}` }}>
            {fmtP(r.min)} to {fmtP(r.max)} <span className="pos-unit">USDC per WETH</span>
          </h1>
          <p className="pool-sub">
            USDC / WETH, Pawtom. Owner{" "}
            <a href={`${EXPLORER}/address/${pos.owner}`} target="_blank" rel="noreferrer" className="mono">
              {pos.owner.slice(0, 6)}…{pos.owner.slice(-4)}
            </a>
            {mine ? " (you)" : ""}
          </p>
        </div>
        <span className="status-pill" data-in={inRange || undefined}>
          <i aria-hidden /> {inRange ? "In range: earning" : "Out of range: not earning"}
        </span>
      </header>
      {!pos.pawtom ? <p className="tx-warning">This position is in a different pool, not the Pawtom USDC/WETH pool.</p> : null}
      {!inRange && pos.liquidity > 0n ? (
        <p className="tx-warning">
          The price ({fmtP(now)}) is {now > r.max ? "above" : "below"} your range, so this position earns nothing now. Remove it, or open a new position
          around the current price.
        </p>
      ) : null}

      <div className="pn-grid">
        <section className="panel" aria-label="Range">
          <RangeChart
            bands={bands}
            currentTick={pool.tick}
            muTick={Math.round(pool.mu / Math.log(1.0001))}
            deadZoneTicks={Math.round(pool.z / Math.log(1.0001))}
            lower={pos.lower}
            upper={pos.upper}
            status={bandStatus}
            onRetry={() => bandsQ.refetch()}
          />
        </section>
        <div className="pp-side">
          <section className="panel">
            <h2>Liquidity</h2>
            <dl className="pp-dl">
              <div>
                <dt>USDC</dt>
                <dd className="num">{formatAmount(BigInt(Math.floor(amt.amount0)), 6, 2)}</dd>
              </div>
              <div>
                <dt>WETH</dt>
                <dd className="num">{formatAmount(BigInt(Math.floor(amt.amount1)), 18, 6)}</dd>
              </div>
              <div>
                <dt>Share of each charge, now</dt>
                <dd className="num lp-figure">{(share * 100).toFixed(share < 0.01 ? 3 : 1)}%</dd>
              </div>
            </dl>
          </section>
          {mine && pos.liquidity > 0n ? (
            <section className="panel pp-actions">
              <h2>Manage</h2>
              <p className="pp-note">Collect sends your share of LP fees and Pawtom charges earned so far. Removing liquidity collects them too.</p>
              <button type="button" className="btn btn-primary btn-block" onClick={() => setSheet("collect")}>
                Collect earnings
              </button>
              <button type="button" className="btn btn-block-secondary btn" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
                {adding ? "Close" : "Add liquidity"}
              </button>
              <div className="remove-box">
                <span className="pi-label">Remove</span>
                <div className="seg">
                  {[25, 50, 75, 100].map((v) => (
                    <button key={v} type="button" className="seg-btn" data-on={pct === v || undefined} onClick={() => setPct(v)}>
                      {v === 100 ? "All" : `${v}%`}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-block-secondary btn danger-btn" onClick={() => setSheet("remove")}>
                  Remove {pct === 100 ? "all and close" : `${pct}%`}
                </button>
              </div>
            </section>
          ) : !mine ? (
            <p className="pp-note">Read-only: connect the owner’s wallet to manage this position.</p>
          ) : null}
          {adding && mine ? (
            <section className="panel">
              <Deposit pool={pool} lower={pos.lower} upper={pos.upper} tokenId={pos.tokenId} />
            </section>
          ) : null}
        </div>
      </div>

      <TxSheet
        open={sheet === "collect"}
        onOpenChange={(o) => !o && setSheet(null)}
        title="Review: collect earnings"
        confirmLabel="Collect"
        doneToast={`Collected earnings from position #${pos.tokenId}`}
        steps={[{ key: "collect", label: "Collect fees and charges", run: () => send(decreaseCalldata({ tokenId: pos.tokenId, liquidity: 0n, amount0Min: 0n, amount1Min: 0n, owner: address! })) }]}
        onDone={done}
        review={
          <>
            <ReviewRow label="Position" value={`#${pos.tokenId}`} />
            <ReviewRow label="Sends to" value={`${address?.slice(0, 6)}…${address?.slice(-4)}`} />
            <ReviewRow label="Your liquidity" value="Unchanged" />
          </>
        }
        success={<p className="tx-done-title">Earnings collected</p>}
      />
      <TxSheet
        open={sheet === "remove"}
        onOpenChange={(o) => !o && setSheet(null)}
        title={pct === 100 ? "Review: close position" : `Review: remove ${pct}%`}
        confirmLabel={pct === 100 ? "Remove all and close" : `Remove ${pct}%`}
        doneToast={pct === 100 ? `Closed position #${pos.tokenId}` : `Removed ${pct}% of position #${pos.tokenId}`}
        warning="This returns tokens to your wallet. The removed liquidity stops earning immediately."
        steps={[
          {
            key: "remove",
            label: pct === 100 ? "Remove all liquidity and close" : `Remove ${pct}% of the liquidity`,
            run: () =>
              send(
                pct === 100
                  ? burnCalldata({ tokenId: pos.tokenId, amount0Min: 0n, amount1Min: 0n, owner: address! })
                  : decreaseCalldata({ tokenId: pos.tokenId, liquidity: removeL, amount0Min: 0n, amount1Min: 0n, owner: address! }),
              ),
          },
        ]}
        onDone={done}
        review={
          <>
            <ReviewRow label="You receive about" value={`${formatAmount(BigInt(Math.floor((amt.amount0 * pct) / 100)), 6, 2)} USDC`} />
            <ReviewRow label="and" value={`${formatAmount(BigInt(Math.floor((amt.amount1 * pct) / 100)), 18, 6)} WETH`} />
            <ReviewRow label="Plus" value="your uncollected fees and charges" strong />
          </>
        }
        success={<p className="tx-done-title">{pct === 100 ? "Position closed" : "Liquidity removed"}</p>}
      />
    </main>
  );
}
