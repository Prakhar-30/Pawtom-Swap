import "../styles/pool.css";

import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Deposit } from "../components/pool/Deposit";
import { RangeChart } from "../components/pool/RangeChart";
import { displayPrice } from "../lib/chain";
import { fullRange } from "../lib/liquidity";
import { SPACING, priceAtTick, priceRangeForTicks, ticksForPriceRange, useLiquidityBands } from "../lib/pool";
import { usePool } from "../lib/usePool";
import { TokenIcon } from "../components/TokenIcon";
import { useUrlState } from "../lib/urlState";

export const meta = () => [{ title: "New position on Pawtom" }];

const PRESETS = [
  { key: "narrow", label: "Narrow ±1%", pct: 0.01, hint: "Earns the most per dollar, and leaves the range most often." },
  { key: "common", label: "Common ±5%", pct: 0.05, hint: "A balance between share of each charge and time in range." },
  { key: "wide", label: "Wide ±15%", pct: 0.15, hint: "Stays in range through larger moves, with a smaller share." },
  { key: "full", label: "Full range", pct: 0, hint: "Always in range; the smallest share of each charge." },
] as const;

const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: 2 });

function PriceInput({ label, value, onCommit, sub }: { label: string; value: number; onCommit: (v: number) => void; sub: string }) {
  const [text, setText] = useState(fmtP(value));
  useEffect(() => setText(fmtP(value)), [value]);
  const commit = () => {
    const v = Number(text.replace(/,/g, ""));
    if (v > 0 && Number.isFinite(v)) onCommit(v);
    else setText(fmtP(value));
  };
  return (
    <label className="price-input">
      <span className="pi-label">{label}</span>
      <input
        className="tnum"
        name={label.toLowerCase().replace(/\s+/g, "-")}
        autoComplete="off"
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      <span className="pi-sub">{sub}</span>
    </label>
  );
}

export default function NewPosition() {
  const { data: pool } = usePool();
  const bandsQ = useLiquidityBands();
  const bands = bandsQ.data ?? [];
  const bandStatus = bandsQ.data ? "ready" : bandsQ.isError || bandsQ.failureCount > 0 ? "error" : "loading";
  // Named presets live in the URL (?range=wide); a hand-dragged range is local and clears the parameter.
  const [urlPreset, setUrlPreset] = useUrlState("range", "common", ["narrow", "common", "wide", "full"] as const);
  const [preset, setPresetState] = useState<string>(urlPreset);
  const setPreset = (k: string) => {
    setPresetState(k);
    setUrlPreset(k === "custom" ? "common" : (k as typeof urlPreset));
  };
  const [range, setRange] = useState<{ lower: number; upper: number } | null>(null);

  // Apply a preset around the current price.
  useEffect(() => {
    if (!pool) return;
    const p = PRESETS.find((x) => x.key === preset);
    if (!p) return;
    if (p.key === "full") setRange(fullRange(SPACING));
    else {
      const price = displayPrice(pool.u);
      setRange(ticksForPriceRange(price * (1 - p.pct), price * (1 + p.pct)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, pool?.block === undefined]);

  if (!pool || !range)
    return (
      <main id="main" className="pool-new">
        <div className="skeleton" style={{ height: 360, width: "100%" }} />
      </main>
    );

  const now = displayPrice(pool.u);
  const pr = priceRangeForTicks(range.lower, range.upper);
  const isFull = range.lower <= fullRange(SPACING).lower;
  const pct = (p: number) => `${p >= now ? "+" : ""}${(((p - now) / now) * 100).toFixed(2)}% from now`;
  const custom = (lower: number, upper: number) => {
    setPreset("custom");
    setRange({ lower, upper });
  };
  const hint = PRESETS.find((p) => p.key === preset)?.hint ?? "A custom range: earns while the price is inside it.";

  return (
    <main id="main" className="pool-new">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link viewTransition to="/pool">Pool</Link>
        <span aria-hidden>/</span>
        <span aria-current="page">New position</span>
      </nav>
      <h1 className="visually-hidden">New position</h1>
      <div className="pn-grid">
        <section className="panel pn-chart" aria-labelledby="pn-chart-title">
          <header className="panel-head">
            <h2 id="pn-chart-title">Choose where your liquidity works</h2>
          </header>
          <RangeChart
            bands={bands}
            currentTick={pool.tick}
            muTick={Math.round(pool.mu / Math.log(1.0001))}
            deadZoneTicks={Math.round(pool.z / Math.log(1.0001))}
            lower={isFull ? pool.tick - 20000 : range.lower}
            upper={isFull ? pool.tick + 20000 : range.upper}
            status={bandStatus}
            onRetry={() => bandsQ.refetch()}
            onChange={custom}
          />
          <p className="panel-foot">
            Drag the handles or type prices. Prices snap to the pool’s tick spacing. A swap past the dead zone around μ pays its charge to whatever liquidity is in range at that moment.
          </p>
        </section>

        <section className="panel pn-form" aria-label="Range and deposit">
          <div className="pool-line">
            <span className="pair-marks" aria-hidden>
              <TokenIcon symbol="USDC" />
              <TokenIcon symbol="WETH" />
            </span>
            <span>
              <b>USDC / WETH</b> <span className="muted">Pawtom hook, 4.5 bps LP fee</span>
            </span>
          </div>
          <div className="seg presets" role="radiogroup" aria-label="Range presets">
            {PRESETS.map((p) => (
              <button key={p.key} type="button" role="radio" aria-checked={preset === p.key} className="seg-btn" data-on={preset === p.key || undefined} onClick={() => setPreset(p.key)}>
                {p.label}
              </button>
            ))}
          </div>
          <p className="range-hint">{hint}</p>
          {isFull ? (
            <p className="full-note">Full range: from the lowest to the highest price the pool allows.</p>
          ) : (
            <div className="price-pair">
              <PriceInput label="Min price" value={pr.min} sub={pct(pr.min)} onCommit={(v) => custom(range.lower, ticksForPriceRange(v, pr.max).upper)} />
              <PriceInput label="Max price" value={pr.max} sub={pct(pr.max)} onCommit={(v) => custom(ticksForPriceRange(pr.min, v).lower, range.upper)} />
            </div>
          )}
          <p className="unit-note">USDC per WETH. Now {fmtP(now)}; μ {fmtP(priceAtTick(Math.round(pool.mu / Math.log(1.0001))))}.</p>
          <Deposit pool={pool} lower={range.lower} upper={range.upper} />
        </section>
      </div>
    </main>
  );
}
