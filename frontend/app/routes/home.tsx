import "../styles/landing.css";

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { gsap } from "gsap";
import { PriceValley, type ValleyParams } from "../components/PriceValley";
import { CatActor } from "../components/art/CatActor";
import { HowItWorks } from "../components/HowItWorks";
import { Tagline } from "../components/Tagline";
import { ReviewPreview } from "../components/ReviewPreview";
import { FAQ, faqId } from "../lib/faq";
import { useAnalytics } from "../lib/analytics";
import { displayPrice } from "../lib/chain";
import { BPS, chargeRate } from "../lib/pawtom-math";
import { usePool, useNow } from "../lib/usePool";

// The defaults the hook was deployed with, so the pre-rendered valley is real geometry before the live read lands.
const DEFAULTS: ValleyParams = {
  u: 19.6240451,
  mu: 19.6240451,
  w: 3.4875e-4,
  z: 4.5e-4,
  cap: 0.004,
  interval: 60,
  lastCollapse: 0,
};

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 1280, height: 720 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setSize({ width: Math.round(e.contentRect.width), height: Math.round(e.contentRect.height) }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}

const fmtPrice = (p: number) => p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct = (bps: number, sign = false) => `${sign && bps > 0 ? "+" : ""}${(bps / 100).toFixed(2)}%`;

function Hero() {
  const { data } = usePool();
  const now = useNow();
  const params: ValleyParams = data ?? { ...DEFAULTS, lastCollapse: now - 20 };
  const [move, setMove] = useState(10);
  const [remeasure, setRemeasure] = useState(0);
  const preview = useRef<gsap.core.Tween | null>(null);
  const { ref, width, height } = useSize<HTMLDivElement>();

  const due = now - params.lastCollapse >= params.interval;
  const mu = due ? params.u : params.mu + (params.u - params.mu) * remeasure;
  const rate = chargeRate(params.u, params.u + move * BPS, mu, params.w, params.z, params.cap);
  const elapsed = Math.max(0, now - params.lastCollapse);

  // The re-measure preview glides μ to the price (or back), so the valley visibly moves under the trade.
  const togglePreview = () => {
    preview.current?.kill();
    const state = { v: remeasure };
    const to = remeasure > 0.5 ? 0 : 1;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setRemeasure(to);
    preview.current = gsap.to(state, { v: to, duration: 0.9, ease: "power3.out", onUpdate: () => setRemeasure(state.v) });
  };

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-left">
        <div className="title-block float-card">
          <h1 id="hero-title">Swaps pay for how far they move the price.</h1>
          <p className="lede">Swaps near the last measured price pay the LP fee. Moves away pay LPs.</p>
          <div className="title-actions">
            <Link to="/swap" className="btn btn-primary" viewTransition>
              Try a swap, no wallet needed
            </Link>
            <Link to="/pool/new" className="btn" viewTransition>
              Provide liquidity
            </Link>
          </div>
          <p className="title-foot">
            <b className="num">2,190 of 2,190</b> replayed swaps matched the model, on the live hook. Drag your trade along the valley, or{" "}
            <a href="#how" className="text-link">
              see how it works
            </a>
            .
          </p>
        </div>
        {/* The cat lives here on the landing, under the title: drawn in place, with life in the drawing. */}
        <div className="hero-cat-slot" data-cat-slot="hero" aria-hidden>
          <CatActor mode="live" size="fill" track interactive />
        </div>
      </div>

      <div className="hero-right">
        <div className="hero-valley" ref={ref}>
          <PriceValley params={params} now={now} move={move} onMove={setMove} width={width} height={height} remeasure={remeasure} />
        </div>

        <div className="legend float-card" role="group" aria-labelledby="legend-title" aria-live="polite">
          <div className="legend-result" data-charged={rate > 0 || undefined}>
            <p className="legend-title" id="legend-title">
              Your trade moves the price <span className="num">{fmtPct(move, true)}</span>
            </p>
            <span className="num legend-big">{rate > 0 ? `${fmtPct(rate / BPS)} extra` : "No extra charge"}</span>
            <span>
              {rate > 0
                ? "paid to the pool's LPs, on top of the 0.045% LP fee"
                : "inside the free zone, or back toward μ: only the 0.045% LP fee"}
            </span>
          </div>
          <dl>
            <div>
              <dt>Price now</dt>
              <dd className="num">{data ? `${fmtPrice(displayPrice(params.u))} USDC per WETH` : <span className="skeleton" />}</dd>
            </div>
            <div>
              <dt>Measured price μ</dt>
              <dd className="num">{data ? fmtPrice(displayPrice(mu)) : <span className="skeleton" />}</dd>
            </div>
            <div>
              <dt>Re-measures</dt>
              <dd className="num">{due ? "at the next swap" : `in ${Math.ceil(params.interval - elapsed)} s`}</dd>
            </div>
          </dl>
          {due ? null : (
            <button type="button" className="btn btn-sm legend-preview" onClick={togglePreview} aria-pressed={remeasure > 0.5}>
              {remeasure > 0.5 ? "Back to the live price" : "Preview a re-measure"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

const SPLIT = [1, 0.7499, 0.6665, 0.6248, 0.5998, 0.5832, 0.5713, 0.5623, 0.5554, 0.5498, 0.5453, 0.5415, 0.5383, 0.5355, 0.5332, 0.5311, 0.5292, 0.5276, 0.5261, 0.5248];

function SplitChart() {
  const W = 520;
  const H = 240;
  const px = (n: number) => 44 + ((n - 1) / 19) * (W - 64);
  const py = (v: number) => 20 + (1 - v) * ((H - 56) / 0.55);
  const linear = SPLIT.map((v, i) => `${i ? "L" : "M"}${px(i + 1).toFixed(1)} ${py(v).toFixed(1)}`).join("");
  return (
    <figure className="chart" aria-labelledby="split-title">
      <h3 className="chart-title" id="split-title">
        Splitting a +40 bps move into 1 to 20 swaps saves nothing with Pawtom
      </h3>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Share of the one-swap charge kept when a 40 bps move is split into up to 20 swaps: Pawtom keeps 99.97 percent, a linear anchor surcharge falls to 52 percent">
        {[1, 0.75, 0.5].map((v) => (
          <g key={v} className="chart-grid">
            <line x1={44} x2={W - 20} y1={py(v)} y2={py(v)} />
            <text x={36} y={py(v) + 4} textAnchor="end">{Math.round(v * 100)}%</text>
          </g>
        ))}
        {[1, 5, 10, 15, 20].map((n) => (
          <text key={n} className="chart-axis" x={px(n)} y={H - 18} textAnchor="middle">{n}</text>
        ))}
        <text className="chart-axis" x={(W + 24) / 2} y={H - 1} textAnchor="middle">swaps the move is split into</text>
        <path d={linear} className="series-other" />
        <line x1={px(1)} x2={px(20)} y1={py(0.99969)} y2={py(0.99969)} className="series-pawtom" />
        <text x={px(20)} y={py(0.99969) - 10} textAnchor="end" className="series-label pawtom">Pawtom 99.97%</text>
        <text x={px(20)} y={py(0.5248) - 10} textAnchor="end" className="series-label">Linear surcharge 52%</text>
      </svg>
    </figure>
  );
}

function Evidence() {
  return (
    <section className="evidence" aria-labelledby="evidence-title">
      <h2 id="evidence-title">Backtests and an on-chain replay, including where they fall short</h2>
      <div className="evidence-grid">
        <SplitChart />
        <div className="evidence-facts">
          <div className="fact">
            <p className="fact-num">8–10%</p>
            <p>less LP loss than a plain pool across six years of minute data, with retail routed to the better price.</p>
          </div>
          <div className="fact">
            <p className="fact-num">2,190 of 2,190</p>
            <p>daily swaps from six years, replayed through the live hook on Unichain Sepolia, matched the model. The total charge agreed to 100.000000%.</p>
          </div>
          <div className="fact fact-caveat">
            <p className="fact-num">About 2×</p>
            <p>
              On real Unichain flow, moves away paid about twice as much per dollar as moves back. The charge measures distance, not information. Next: a reference that tracks fair value
              inside the window, without an oracle.
            </p>
          </div>
        </div>
      </div>
      <p className="evidence-more">
        <Link viewTransition to="/docs">Read the mechanism and the full evidence</Link>
      </p>
    </section>
  );
}

/** The pool, live: what the hook has actually done on chain. Values wait for the read; nothing is made up. */
function LiveStrip() {
  const { data: pool } = usePool();
  const { data: a } = useAnalytics();
  const items: [string, string | null][] = [
    ["Price now", pool ? `${fmtPrice(displayPrice(pool.u))} USDC per WETH` : null],
    ["Swaps through the hook", a ? a.totals.swaps.toLocaleString("en-US") : null],
    ["Paid a charge", a ? `${a.totals.charged.toLocaleString("en-US")}` : null],
    ["Charges paid to LPs", a ? `${a.totals.chargeUsdc.toLocaleString("en-US", { maximumFractionDigits: 2 })} test USDC` : null],
  ];
  return (
    <section className="live-strip" aria-label="The pool, live">
      <dl>
        {items.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="num">{v ?? <span className="skeleton" />}</dd>
          </div>
        ))}
      </dl>
      <Link viewTransition to="/analytics" className="text-link">
        Pool analytics
      </Link>
    </section>
  );
}

const ROUTES = [
  { to: "/swap", title: "Trade", body: "Swap test USDC and WETH. The charge is shown before you sign, and a simulation needs no wallet." },
  { to: "/pool/new", title: "Provide liquidity", body: "Choose a price range and deposit. You earn the LP fee plus every Pawtom charge while in range." },
  { to: "/docs/integrating", title: "Integrate", body: "Attach the hook to your own v4 pool, with the parameters and the calibration tool." },
];

function LandingFaq() {
  return (
    <section className="lfaq" aria-labelledby="faq-title">
      <h2 id="faq-title">Questions before you try it</h2>
      <dl className="lfaq-list">
        {FAQ.filter((f) => f.landing).map(({ q, a }) => (
          <div key={q} id={faqId(q)}>
            <dt>{q}</dt>
            <dd>{a}</dd>
          </div>
        ))}
      </dl>
      <p className="lfaq-more">
        <Link viewTransition to="/docs/faq" className="text-link">
          All questions
        </Link>
      </p>
    </section>
  );
}

function Close() {
  return (
    <section className="close" aria-labelledby="close-title">
      <div className="close-cta">
        <h2 id="close-title">See the charge on a real pool before you sign anything</h2>
        <div className="title-actions">
          <Link to="/swap" className="btn btn-primary" viewTransition>
            Try a swap, no wallet needed
          </Link>
        </div>
        <p className="close-note">Test tokens only. A simulation sends nothing, and a real swap shows the charge for review first.</p>
      </div>
      <ul className="route-cards">
        {ROUTES.map((r) => (
          <li key={r.to}>
            <Link to={r.to} className="route-card" viewTransition>
              <span className="route-title">{r.title}</span>
              <span className="route-body">{r.body}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <span>Pawtom, a Uniswap v4 hook. Testnet only: tokens have no value.</span>
      <nav aria-label="Footer">
        <a href="https://github.com/Prakhar-30/Pawtom-Swap">GitHub</a>
        <a href="https://unichain-sepolia.blockscout.com/address/0x4c252FC4735909D935e1BdD29C82ab3E130510c4">Hook contract</a>
        <Link viewTransition to="/docs">Docs</Link>
      </nav>
    </footer>
  );
}

export default function Home() {
  return (
    <main id="main" className="landing">
      <Hero />
      <LiveStrip />
      <HowItWorks />
      <div className="band-inverse">
        <ReviewPreview />
      </div>
      <div className="band-accent">
        <Tagline />
      </div>
      <Evidence />
      <LandingFaq />
      <div className="band-inverse">
        <Close />
      </div>
      <Footer />
    </main>
  );
}
