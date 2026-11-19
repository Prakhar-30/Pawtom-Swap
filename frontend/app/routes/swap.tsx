import "../styles/swap.css";

import * as Tabs from "@radix-ui/react-tabs";
import { useQuery } from "@tanstack/react-query";
import { memo, useDeferredValue, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "react-router";
import { PriceValley } from "../components/PriceValley";
import { SwapButton } from "../components/swap/SwapButton";
import { SwapCard, effectiveSlippage, type Slippage } from "../components/swap/SwapCard";
import { inputForMove } from "../lib/amounts";
import { EXPLORER, MAIN_POOL, USDC, WETH } from "../lib/contracts";
import { BPS, kernel } from "../lib/pawtom-math";
import { formatAmount, getQuote, parseAmount, rateBps, type Quote } from "../lib/quote";
import { useRecentSwaps } from "../lib/swaps";
import { usePool, useNow } from "../lib/usePool";

export const meta = () => [{ title: "Swap on Pawtom" }];

function useSize<T extends HTMLElement>(fallback = { width: 640, height: 420 }) {
  const ref = useRef<T>(null);
  const [size, setSize] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ width: Math.round(e.contentRect.width), height: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}

// The tabs take stable props, so the page's one-second clock does not re-render them.
const CurveTab = memo(function CurveTab({ quote, w, z, cap }: { quote?: Quote; w: number; z: number; cap: number }) {
  // K(x) beyond the dead zone, with this swap's path shaded: the shaded area over the path length is avgK.
  const W = 560;
  const H = 240;
  const span = (z + 5 * w) / BPS;
  const px = (b: number) => 40 + (b / span) * (W - 60);
  const py = (k: number) => H - 36 - k * (H - 70);
  const pts = Array.from({ length: 121 }, (_, i) => (i / 120) * span);
  const curve = pts.map((b, i) => `${i ? "L" : "M"}${px(b).toFixed(1)} ${py(kernel(b * BPS - z, w)).toFixed(1)}`).join("");
  const a = quote ? Math.abs(quote.u0 - quote.mu) / BPS : 0;
  const b = quote ? Math.abs(quote.u1 - quote.mu) / BPS : 0;
  const lo = Math.min(a, b);
  const hi = Math.min(span, Math.max(a, b));
  const away = quote ? Math.abs(quote.u1 - quote.mu) > Math.abs(quote.u0 - quote.mu) : false;
  const area = away
    ? [
        `M${px(lo).toFixed(1)} ${py(0)}`,
        ...Array.from({ length: 41 }, (_, i) => {
          const x = lo + ((hi - lo) * i) / 40;
          return `L${px(x).toFixed(1)} ${py(kernel(x * BPS - z, w)).toFixed(1)}`;
        }),
        `L${px(hi).toFixed(1)} ${py(0)}Z`,
      ].join("")
    : "";
  return (
    <figure className="curve">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Charge kernel: zero inside the dead zone, rising to one far beyond it; this swap's path shaded">
        <rect x={px(0)} y={py(1)} width={px(z / BPS) - px(0)} height={py(0) - py(1)} className="curve-dz" />
        <line x1={px(0)} x2={px(span)} y1={py(0)} y2={py(0)} className="curve-axis" />
        <line x1={px(0)} x2={px(span)} y1={py(1)} y2={py(1)} className="curve-cap" />
        {area ? <path d={area} className="curve-area" /> : null}
        <path d={curve} className="curve-line" />
        <text x={px(0)} y={H - 12}>0</text>
        <text x={px(z / BPS)} y={H - 12} textAnchor="middle">{(z / BPS).toFixed(1)}</text>
        <text x={px(span)} y={H - 12} textAnchor="end">{span.toFixed(0)} bps from μ</text>
        <text x={px(0) - 8} y={py(1) + 4} textAnchor="end">K = 1</text>
        <text x={px(0) + 6} y={py(1) - 8}>dead zone</text>
      </svg>
      <figcaption>
        {quote && quote.rate > 0
          ? `This swap averages K = ${(quote.rate / cap).toFixed(2)} over its path, so it pays ${rateBps(quote.rate).toFixed(1)} bps of the 40 bps cap.`
          : "Moves inside the dead zone or back toward μ pay no charge."}
      </figcaption>
    </figure>
  );
});

const SwapsTab = memo(function SwapsTab() {
  const { data, isLoading, isError } = useRecentSwaps();
  if (isLoading)
    return (
      <ul className="feed" aria-busy>
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="feed-row">
            <span className="skeleton" />
            <span className="skeleton" />
          </li>
        ))}
      </ul>
    );
  if (isError) return <p className="feed-empty">Could not read recent swaps from the RPC. Retrying.</p>;
  if (!data || data.rows.length === 0)
    return (
      <div className="feed-empty">
        <p>No swaps through the pool in the last {Number(data ? data.toBlock - data.fromBlock : 10000n).toLocaleString("en-US")} blocks (about 2.8 hours).</p>
        <p>Testnet pools are quiet. Simulate a swap, or make the first one.</p>
      </div>
    );
  return (
    <ul className="feed scroll-mask">
      {data.rows.map((r) => {
        const usdcIn = r.amount0 < 0n;
        const usdc = r.amount0 < 0n ? -r.amount0 : r.amount0;
        const weth = r.amount1 < 0n ? -r.amount1 : r.amount1;
        const charged = r.donated0 > 0n || r.donated1 > 0n;
        return (
          <li key={r.tx + r.block} className="feed-row" data-charged={charged || undefined}>
            <span className="num">
              {usdcIn ? `${formatAmount(usdc, 6, 2)} USDC → ${formatAmount(weth, 18, 5)} WETH` : `${formatAmount(weth, 18, 5)} WETH → ${formatAmount(usdc, 6, 2)} USDC`}
            </span>
            <span className="num feed-charge">
              {charged ? `${formatAmount(r.donated0, 6, 4)} USDC, ${formatAmount(r.donated1, 18, 6)} WETH to LPs` : "no charge"}
            </span>
            <a href={`${EXPLORER}/tx/${r.tx}`} target="_blank" rel="noreferrer" className="feed-link num">
              block {r.block.toString()}
            </a>
          </li>
        );
      })}
    </ul>
  );
});

export default function SwapPage() {
  const { data: pool } = usePool();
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
    queryFn: () => getQuote({ tokenIn, tokenOut, amount: amount!, exactIn }, pool!, Math.floor(Date.now() / 1000)),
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

  // The map and the card are one control: dragging the paw sets the amount that moves the price that far.
  const moveBps = quote ? (quote.u1 - quote.u0) / BPS : 0;
  const onMove = (bps: number) => {
    if (!pool) return;
    const { zeroForOne, amountIn } = inputForMove(pool, bps);
    const t = zeroForOne ? MAIN_POOL.token0 : MAIN_POOL.token1;
    setTokenIn(t);
    setExactIn(true);
    setText(formatAmount(amountIn, t.decimals, t.decimals === 6 ? 2 : 6).replace(/,/g, ""));
    setSimulated(null);
  };

  const { ref, width, height } = useSize<HTMLDivElement>();
  const slip = effectiveSlippage(slippage, quote, pool, now);

  return (
    <main id="main" className="swap-page">
      <div className="swap-col">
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
            }}
          />
        </SwapCard>
        {simulated ? (
          <section className="sim" aria-live="polite" aria-label="Simulation result">
            <h2>Simulated at block {simulated.block.toString()}</h2>
            <dl className="rows">
              <div className="row">
                <dt>You pay</dt>
                <dd className="num">{formatAmount(simulated.amountIn, simulated.tokenIn.decimals)} {simulated.tokenIn.symbol}</dd>
              </div>
              <div className="row">
                <dt>You receive</dt>
                <dd className="num">{formatAmount(simulated.amountOut, simulated.tokenOut.decimals)} {simulated.tokenOut.symbol}</dd>
              </div>
              <div className="row">
                <dt>Paid to LPs</dt>
                <dd className="num">
                  {simulated.rate > 0
                    ? `${formatAmount(simulated.charge, (simulated.exactIn ? simulated.tokenOut : simulated.tokenIn).decimals)} ${(simulated.exactIn ? simulated.tokenOut : simulated.tokenIn).symbol}, ${rateBps(simulated.rate).toFixed(1)} bps`
                    : "Nothing: inside the dead zone"}
                </dd>
              </div>
              <div className="row">
                <dt>Moves the price</dt>
                <dd className="num">{((simulated.u1 - simulated.u0) / BPS).toFixed(1)} bps</dd>
              </div>
              <div className="row">
                <dt>{simulated.remeasures ? "Re-measures μ" : "Measured price μ"}</dt>
                <dd>{simulated.remeasures ? "yes, at the current price, before charging" : "unchanged until the window ends"}</dd>
              </div>
              <div className="row">
                <dt>Max slippage used</dt>
                <dd className="num">{(slip * 100).toFixed(2)}%</dd>
              </div>
            </dl>
          </section>
        ) : null}
      </div>

      <section className="mech" aria-label="The mechanism, live">
        <Tabs.Root defaultValue="window" className="mech-tabs">
          <Tabs.List className="tabs-list" aria-label="Mechanism views">
            <Tabs.Trigger value="window" className="tab">Charge</Tabs.Trigger>
            <Tabs.Trigger value="curve" className="tab">Curve</Tabs.Trigger>
            <Tabs.Trigger value="swaps" className="tab">Swaps</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="window" className="tab-panel">
            <div className="mech-map" ref={ref}>
              {pool ? (
                <PriceValley params={pool} now={now} move={moveBps || 0} onMove={onMove} width={width} height={height} />
              ) : (
                <div className="map-skeleton skeleton" />
              )}
            </div>
            <p className="mech-note">Drag along the valley to set how far the trade moves the price. Climbing the wall is charged (green, paid to LPs); the free zone and moves back toward μ are not.</p>
          </Tabs.Content>
          <Tabs.Content value="curve" className="tab-panel">
            {pool ? <CurveTab quote={quote} w={pool.w} z={pool.z} cap={pool.cap} /> : <div className="map-skeleton skeleton" />}
          </Tabs.Content>
          <Tabs.Content value="swaps" className="tab-panel">
            <SwapsTab />
          </Tabs.Content>
        </Tabs.Root>
      </section>
    </main>
  );
}
