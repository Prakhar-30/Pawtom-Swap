import * as Popover from "@radix-ui/react-popover";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import type { Token } from "../../lib/contracts";
import type { PoolSnapshot } from "../../lib/chain";
import { BPS } from "../../lib/pawtom-math";
import { formatAmount, formatBalance, rateBps, type Quote } from "../../lib/quote";
import { Link } from "react-router";
import { ChargeMeter } from "./ChargeMeter";
import { TokenIcon } from "../TokenIcon";
import { useBalances } from "../wallet/AccountButton";

export type Slippage = { mode: "auto" } | { mode: "custom"; pct: number };

type Props = {
  pool: PoolSnapshot | undefined;
  now: number;
  tokenIn: Token;
  tokenOut: Token;
  exactIn: boolean;
  text: string;
  onText: (text: string, exactIn: boolean) => void;
  onFlip: () => void;
  quote: Quote | undefined;
  quoting: boolean;
  quoteError: string | null;
  quoteAge: number | null;
  slippage: Slippage;
  onSlippage: (s: Slippage) => void;
  /** The primary action, rendered inside the card so it is never below the fold. */
  children?: ReactNode;
};

/** Auto slippage: a price-impact buffer, plus charge headroom when the window is due or closes within 5 s. */
export function effectiveSlippage(s: Slippage, q: Quote | undefined, pool: PoolSnapshot | undefined, now: number) {
  if (s.mode === "custom") return s.pct / 100;
  const base = 0.005;
  if (!pool) return base;
  const closesIn = pool.interval - (now - pool.lastCollapse);
  const headroom = closesIn <= 5 ? pool.cap : 0;
  return base + headroom + Math.min(0.02, (q?.impact ?? 0) * 0.5);
}

function useHotkeys(map: Record<string, () => void>) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const fn = ref.current[e.key.toLowerCase()];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function TokenChip({ token }: { token: Token }) {
  return (
    <span className="token-chip static" translate="no" style={{ viewTransitionName: `chip-${token.symbol}` }}>
      <TokenIcon symbol={token.symbol} />
      {token.symbol}
    </span>
  );
}

function SettingsPopover({ slippage, onSlippage }: { slippage: Slippage; onSlippage: (s: Slippage) => void }) {
  const [draft, setDraft] = useState(slippage.mode === "custom" ? String(slippage.pct) : "");
  const setAuto = () => {
    const prev = slippage;
    onSlippage({ mode: "auto" });
    setDraft("");
    if (prev.mode === "custom") {
      toast("Slippage set to Auto", { action: { label: "Undo", onClick: () => onSlippage(prev) } });
    }
  };
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="icon-btn" aria-label="Swap settings" title="Settings">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
            <path d="M4 7h10M18 7h2M4 17h4M12 17h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="16" cy="7" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="10" cy="17" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover" sideOffset={8} align="end" collisionPadding={12}>
          <p className="popover-title">Max slippage</p>
          <div className="seg">
            <button type="button" className="seg-btn" data-on={slippage.mode === "auto" || undefined} onClick={setAuto}>
              Auto
            </button>
            <label className="seg-input" data-on={slippage.mode === "custom" || undefined}>
              <input
                inputMode="decimal"
                placeholder="0.50"
                value={draft}
                aria-label="Custom max slippage, percent"
                onChange={(e) => {
                  const v = e.target.value.replace(/[^\d.]/g, "");
                  setDraft(v);
                  const n = Number(v);
                  if (v && n > 0 && n <= 50) onSlippage({ mode: "custom", pct: n });
                }}
              />
              <span>%</span>
            </label>
          </div>
          <p className="popover-note">
            Auto covers price impact, and adds room for the charge when the window is about to reset, because the
            charge is re-measured if another swap lands first.
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function SwapCard(props: Props) {
  const { pool, now, tokenIn, tokenOut, exactIn, text, quote, quoting, quoteError, quoteAge, slippage } = props;
  const [details, setDetails] = useState(false);
  useHotkeys({ f: props.onFlip });

  const payText = exactIn ? text : quote ? formatAmount(quote.amountIn, tokenIn.decimals) : "";
  const getText = !exactIn ? text : quote ? formatAmount(quote.amountOut, tokenOut.decimals) : "";
  const slip = effectiveSlippage(slippage, quote, pool, now);
  const minOut = quote ? (quote.amountOut * BigInt(Math.round((1 - slip) * 1e6))) / 1_000_000n : 0n;
  const maxIn = quote ? (quote.amountIn * BigInt(Math.round((1 + slip) * 1e6))) / 1_000_000n : 0n;
  const chargeToken = exactIn ? tokenOut : tokenIn;
  const price = quote ? Number(quote.amountOut) / 10 ** tokenOut.decimals / (Number(quote.amountIn) / 10 ** tokenIn.decimals) : null;
  const elapsed = pool ? now - pool.lastCollapse : 0;
  const due = pool ? elapsed >= pool.interval : false;
  const fromMuBps = quote ? (quote.u0 - quote.mu) / BPS : 0;
  const startsOutside = !!pool && Math.abs(fromMuBps) > pool.z / BPS;
  const { isConnected } = useAccount();
  const balances = useBalances();
  const balOf = (t: Token) => (t.symbol === "USDC" ? balances.usdc : balances.weth);
  const balIn = balOf(tokenIn);
  const balOut = balOf(tokenOut);
  const short = quote && balIn !== undefined && quote.amountIn > balIn;

  return (
    <section className="swap-card" aria-labelledby="swap-title">
      <header className="swap-head">
        <h1 id="swap-title">Swap</h1>
        <span className="quote-age num" aria-live="polite">
          {quoting && !quote ? "Quoting…" : quoteAge !== null ? `Quote ${quoteAge} s old` : ""}
        </span>
        <SettingsPopover slippage={slippage} onSlippage={props.onSlippage} />
      </header>

      <div className="field" data-active={exactIn || undefined}>
        <label htmlFor="pay" className="field-label">
          You pay
        </label>
        <div className="field-row">
          <input
            id="pay"
            name="pay"
            className="amount tnum"
            data-pending={(!exactIn && quoting) || undefined}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={payText}
            onChange={(e) => props.onText(e.target.value.replace(/[^\d.,]/g, ""), true)}
          />
          <TokenChip token={tokenIn} />
        </div>
        {isConnected && balIn !== undefined ? (
          <div className="field-foot">
            <span className="num" data-short={short || undefined}>
              Balance {formatBalance(balIn, tokenIn.decimals)}
            </span>
            {balIn > 0n ? (
              <button
                type="button"
                className="max-btn"
                onClick={() => props.onText(formatAmount(balIn, tokenIn.decimals, tokenIn.decimals).replace(/,/g, ""), true)}
              >
                Max
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flip-row">
        <button type="button" className="flip" onClick={props.onFlip} aria-label="Flip direction" title="Flip (F)">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
            <path d="M12 4v15m0 0-5.5-5.5M12 19l5.5-5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {/* You receive keeps its own look (a flat, dimmer panel) so pay and receive read apart at a glance. */}
      <div className="field field-out" data-active={!exactIn || undefined}>
        <label htmlFor="get" className="field-label">
          You receive
        </label>
        <div className="field-row">
          <input
            id="get"
            name="receive"
            className="amount tnum"
            data-pending={(exactIn && quoting) || undefined}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={getText}
            onChange={(e) => props.onText(e.target.value.replace(/[^\d.,]/g, ""), false)}
          />
          <TokenChip token={tokenOut} />
        </div>
        {isConnected && balOut !== undefined ? (
          <div className="field-foot">
            <span className="num">Balance {formatBalance(balOut, tokenOut.decimals)}</span>
          </div>
        ) : null}
      </div>

      {quoteError ? <p className="swap-error">{quoteError}</p> : null}

      <div className="charge-block" data-charged={quote && quote.rate > 0 ? true : undefined}>
        <div className="row">
          <span>Pawtom charge</span>
          <span className="num strong">
            {quote ? (
              quote.rate > 0 ? (
                <>
                  {rateBps(quote.rate).toFixed(1)} bps, {formatAmount(quote.charge, chargeToken.decimals)} {chargeToken.symbol} to LPs
                </>
              ) : (
                "None"
              )
            ) : (
              "—"
            )}
          </span>
        </div>
        <ChargeMeter rate={quote?.rate ?? 0} cap={pool?.cap ?? 0.004} startsOutside={startsOutside} />
        <p className="charge-note">
          {quote ? (exactIn ? "Taken from what you receive." : "Added to what you pay.") : "Enter an amount to see the charge before you sign."}{" "}
          <Link viewTransition to="/docs/mechanism" className="text-link">
            How the charge works
          </Link>
        </p>
      </div>

      <dl className="rows">
        <div className="row">
          <dt>{exactIn ? "Minimum received" : "Maximum paid"}</dt>
          <dd className="num">
            {quote
              ? exactIn
                ? `${formatAmount(minOut, tokenOut.decimals)} ${tokenOut.symbol}`
                : `${formatAmount(maxIn, tokenIn.decimals)} ${tokenIn.symbol}`
              : "—"}
          </dd>
        </div>
        <div className="row">
          <dt>Network cost</dt>
          <dd className="num">under 0.0001 ETH</dd>
        </div>
      </dl>

      <button type="button" className="details-toggle" aria-expanded={details} onClick={() => setDetails((d) => !d)}>
        <span className="num">
          {price ? `1 ${tokenIn.symbol} = ${price.toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${tokenOut.symbol}` : "Details"}
          {quote ? `, impact ${(quote.impact * 100).toFixed(2)}%` : ""}
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden style={{ transform: details ? "rotate(180deg)" : undefined }}>
          <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      {details ? (
        <dl className="rows rows-details">
          <div className="row">
            <dt>LP fee</dt>
            <dd className="num">{pool ? (pool.fee / BPS).toFixed(1) : "4.5"} bps</dd>
          </div>
          <div className="row">
            <dt>Price impact</dt>
            <dd className="num">{quote ? `${(quote.impact * 100).toFixed(3)}%` : "—"}</dd>
          </div>
          <div className="row">
            <dt>Max slippage</dt>
            <dd className="num">
              {(slip * 100).toFixed(2)}% {slippage.mode === "auto" ? "(Auto)" : ""}
            </dd>
          </div>
          <div className="row">
            <dt>Route</dt>
            <dd>Pawtom pool, one hop</dd>
          </div>
        </dl>
      ) : null}

      {props.children}

      <p className="window-line" data-due={due || undefined}>
        {!pool
          ? "Reading the window…"
          : due
            ? "Window due: your swap re-measures the price first. The charge is re-quoted when you submit."
            : `Window open ${Math.floor(elapsed)} s of ${pool.interval} s. The price was last measured ${Math.floor(elapsed)} s ago.`}
      </p>
    </section>
  );
}
