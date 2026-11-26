import "../styles/dashboard.css";
import "../styles/swap.css";

import * as Tabs from "@radix-ui/react-tabs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type CSSProperties, memo, useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router";
import { PriceValley } from "../components/PriceValley";
import { PoolActivity } from "../components/pool/PoolActivity";
import { SimulationModal } from "../components/swap/SimulationModal";
import { SwapButton } from "../components/swap/SwapButton";
import { SwapCard, effectiveSlippage, type Slippage } from "../components/swap/SwapCard";
import { USDC, WETH } from "../lib/contracts";
import { displayMoveBps, measurementStatus } from "../lib/chain";
import { BPS, kernel } from "../lib/pawtom-math";
import { formatAmount, getQuote, parseAmount, rateBps, type Quote } from "../lib/quote";
import { usePool, useNow } from "../lib/usePool";
import { noteOwnWrite } from "../lib/supabase";

export const meta = () => [{ title: "Swap on Pawtom" }];

function useSize<T extends HTMLElement>(fallback = { width: 640, height: 420 }) {
  // A callback ref, so a remounted element is measured again: Radix re-creates a tab's panel when you come back to
  // it, and an effect that observed the first element only would leave the chart at zero size.
  const [size, setSize] = useState(fallback);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => setSize({ width: Math.round(e.contentRect.width), height: Math.round(e.contentRect.height) }));
    obs.observe(el);
    ro.current = obs;
  }, []);
  return { ref, ...size };
}

// The tabs take stable props, so the page's one-second clock does not re-render them.
const CurveTab = memo(function CurveTab({ quote, measured, w, z, cap }: { quote?: Quote; measured: number; w: number; z: number; cap: number }) {
  // K(x) against the size of the last block's move, with the live measurement marked.
  const W = 560;
  const H = 240;
  const m = Math.abs(measured);
  const span = Math.max((z + 5 * w) / BPS, m + 0.5);
  const px = (b: number) => 40 + (b / span) * (W - 60);
  const py = (k: number) => H - 36 - k * (H - 70);
  const pts = Array.from({ length: 121 }, (_, i) => (i / 120) * span);
  const curve = pts.map((b, i) => `${i ? "L" : "M"}${px(b).toFixed(1)} ${py(kernel(b * BPS - z, w)).toFixed(1)}`).join("");
  const k = kernel(m * BPS - z, w);
  return (
    <figure className="curve">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Momentum kernel: zero inside the dead zone, rising to one for large measured moves; the live measurement marked">
        <rect x={px(0)} y={py(1)} width={px(z / BPS) - px(0)} height={py(0) - py(1)} className="curve-dz" />
        <line x1={px(0)} x2={px(span)} y1={py(0)} y2={py(0)} className="curve-axis" />
        <line x1={px(0)} x2={px(span)} y1={py(1)} y2={py(1)} className="curve-cap" />
        <path d={curve} className="curve-line" />
        {m > 0 ? <line x1={px(m)} x2={px(m)} y1={py(0)} y2={py(k)} className="curve-area" strokeWidth={3} /> : null}
        <text x={px(0)} y={H - 12}>0</text>
        <text x={px(z / BPS)} y={H - 12} textAnchor="middle">{(z / BPS).toFixed(1)}</text>
        <text x={px(span)} y={H - 12} textAnchor="end">{span.toFixed(1)} bps moved in the last block</text>
        <text x={px(0) - 8} y={py(1) + 4} textAnchor="end">K = 1</text>
        <text x={px(0) + 6} y={py(1) - 8}>dead zone</text>
      </svg>
      <figcaption>
        {quote && quote.rate > 0
          ? `Your swap continues a ${m.toFixed(1)} bps move: K = ${(quote.rate / cap).toFixed(2)}, so it pays ${rateBps(quote.rate).toFixed(2)} bps of the ${(cap / BPS).toFixed(0)} bps cap.`
          : quote && quote.withMove
            ? "Your swap continues the last move, but the move is inside the dead zone: no charge."
            : "Swaps against the last measured move, or with no recent move, pay only the LP fee."}
      </figcaption>
    </figure>
  );
});

export default function SwapPage() {
  const { data: pool } = usePool();
  const qc = useQueryClient();
  // The swap card spans both rows and stays in view; the chart beside it grows to the card's height, so their tops
  // and bottoms line up and recent swaps start right under both.
  const { ref: cardRef, height: cardH } = useSize<HTMLDivElement>({ width: 0, height: 0 });
  const now = useNow();
  const [tokenIn, setTokenIn] = useState(USDC);
  const tokenOut = tokenIn.address === USDC.address ? WETH : USDC;
  const [exactIn, setExactIn] = useState(true);
  const [text, setText] = useState("");
  const [slippage, setSlippage] = useState<Slippage>({ mode: "auto" });
  const [simulated, setSimulated] = useState<Quote | null>(null);
  const deferred = useDeferredValue(text);
  // Pre-fill from the URL (the command menu's swap presets): /swap?in=USDC&amount=100
  const [search] = useSearchParams();
  useEffect(() => {
    const sym = search.get("in");
    const amt = search.get("amount");
    if (sym && amt && /^\d*\.?\d+$/.test(amt)) {
      setTokenIn(sym.toUpperCase() === WETH.symbol ? WETH : USDC);
      setExactIn(true);
      setText(amt);
    }
  }, [search]);
  const amount = parseAmount(deferred, exactIn ? tokenIn.decimals : tokenOut.decimals);

  const q = useQuery({
    queryKey: ["quote", tokenIn.address, exactIn, amount?.toString(), pool?.block.toString()],
    queryFn: () => getQuote({ tokenIn, tokenOut, amount: amount!, exactIn }, pool!),
    enabled: !!pool && !!amount && amount > 0n,
    placeholderData: (prev) => (prev && prev.tokenIn.address === tokenIn.address && prev.exactIn === exactIn ? prev : undefined),
    retry: 1,
  });
  const quote = amount && amount > 0n ? q.data : undefined;
  const quoteAge = q.dataUpdatedAt && quote ? Math.max(0, now - Math.floor(q.dataUpdatedAt / 1000)) : null;
  // Say why an entered amount can't be quoted, instead of leaving "Enter an amount" with a number in the field.
  const typedToken = exactIn ? tokenIn : tokenOut;
  const typed = deferred.trim().replace(/,/g, "");
  const inputError =
    typed && amount === null && /^\d*\.\d+$/.test(typed) && typed.split(".")[1].length > typedToken.decimals
      ? `${typedToken.symbol} has ${typedToken.decimals} decimal places; that amount is too precise.`
      : typed && amount === 0n
        ? "Enter an amount above zero."
        : null;
  const quoteError = inputError ?? (q.isError ? "No quote: the amount is larger than the pool can fill in its range." : null);

  const flip = () => {
    const apply = () => {
      setTokenIn(tokenOut);
      setExactIn(true);
      setText(quote ? formatAmount(exactIn ? quote.amountOut : quote.amountIn, tokenOut.decimals) : text);
      setSimulated(null);
    };
    // The token chips carry view-transition names, so flipping moves USDC and WETH past each other.
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(() => flushSync(apply));
    else apply();
  };

  // The valley shows the measurement your swap faces, and which way your trade goes on the displayed price.
  const fresh = pool ? measurementStatus(pool, now).fresh : false;
  const measured = pool && fresh ? displayMoveBps(pool.delta) : 0;
  const tradeDir = quote && quote.u1 !== quote.u0 ? (Math.sign(displayMoveBps(quote.u1 - quote.u0)) as -1 | 1) : 0;

  const { ref, width, height } = useSize<HTMLDivElement>();
  const slip = effectiveSlippage(slippage, quote, pool);

  return (
    <main id="main" className="swap-page" style={cardH ? ({ "--card-h": `${cardH}px` } as CSSProperties) : undefined}>
      <div className="swap-col" ref={cardRef}>
        <SwapCard
          pool={pool}
          now={now}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          exactIn={exactIn}
          text={text}
          onText={(t, ei) => {
            setText(t);
            setExactIn(ei);
            setSimulated(null);
          }}
          onFlip={flip}
          quote={quote}
          quoting={q.isFetching}
          quoteError={quoteError}
          quoteAge={quoteAge}
          slippage={slippage}
          onSlippage={setSlippage}
        >
          <SwapButton
            quote={quote}
            slippage={slip}
            loading={q.isFetching}
            onSimulate={() => quote && setSimulated(quote)}
            onSwapped={() => {
              setSimulated(null);
              setText("");
              // Read history from the chain for a short while (the index takes up to a minute to see this swap);
              // Blockscout itself indexes a few seconds behind, so read it now and again shortly.
              noteOwnWrite();
              void qc.invalidateQueries({ queryKey: ["analytics"] });
              setTimeout(() => void qc.invalidateQueries({ queryKey: ["analytics"] }), 8000);
            }}
          />
        </SwapCard>
        <SimulationModal quote={simulated} slip={slip} onClose={() => setSimulated(null)} />
      </div>

      <section className="mech" aria-label="The mechanism, live">
        <Tabs.Root defaultValue="window" className="mech-tabs">
          <Tabs.List className="tabs-list" aria-label="Mechanism views">
            <Tabs.Trigger value="window" className="tab">Charge</Tabs.Trigger>
            <Tabs.Trigger value="curve" className="tab">Curve</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="window" className="tab-panel">
            <div className="mech-map" ref={ref}>
              {pool ? (
                <PriceValley params={pool} measured={measured} trade={tradeDir} width={width} height={height} />
              ) : (
                <div className="map-skeleton skeleton" />
              )}
            </div>
            <p className="mech-note">
              The marker is how far the last block moved the price. A swap that keeps pushing it the same way pays the wall's height to LPs; a swap against it,
              or a move inside the free zone, pays only the LP fee.
            </p>
          </Tabs.Content>
          <Tabs.Content value="curve" className="tab-panel">
            {pool ? <CurveTab quote={quote} measured={measured} w={pool.w} z={pool.z} cap={pool.cap} /> : <div className="map-skeleton skeleton" />}
          </Tabs.Content>
        </Tabs.Root>
      </section>

      {/* Under the chart, the pool's trade tape: the swaps that moved that price. */}
      <section className="swaps-panel" aria-labelledby="recent-swaps-title">
        <header className="panel-head">
          <h2 id="recent-swaps-title">Recent swaps</h2>
          <Link to="/analytics" className="text-link" viewTransition>
            Analytics
          </Link>
        </header>
        <PoolActivity limit={20} label="Recent swaps through the pool" />
      </section>
    </main>
  );
}
