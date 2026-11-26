import "../styles/landing.css";

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { PriceValley, type ValleyParams } from "../components/PriceValley";
import { CatActor } from "../components/art/CatActor";
import { HowItWorks } from "../components/HowItWorks";
import { Tagline } from "../components/Tagline";
import { ReviewPreview } from "../components/ReviewPreview";
import { FAQ, faqId } from "../lib/faq";
import { useAnalytics } from "../lib/analytics";
import { displayMoveBps, displayPrice, measurementStatus } from "../lib/chain";
import { BPS, momentumRate } from "../lib/pawtom-math";
import { usePool, useNow } from "../lib/usePool";

// The defaults the hook was deployed with, so the pre-rendered valley is real geometry before the live read lands.
const DEFAULTS: ValleyParams = {
  w: 1.1 * 9.0369611411506e-5, // kW * sigma0
  z: 0.111 * 4.5e-4, // kZ * fee
  cap: 0.0002,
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
  const params: ValleyParams = data ?? DEFAULTS;
  // "What if the last block had moved the price this much": the reader drags it; it starts at the live measurement.
  const [measured, setMeasured] = useState(1.5);
  const live = data ? displayMoveBps(data.delta) : null;
  const ms = data ? measurementStatus(data, now) : null;
  useEffect(() => {
    if (live !== null && ms?.fresh) setMeasured(Math.round(live * 10) / 10);
    // Only on the first live read: after that the slider is the reader's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data === undefined]);
  const { ref, width, height } = useSize<HTMLDivElement>();
  const rate = momentumRate(measured * BPS, params.w, params.z, params.cap);

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-left">
        <div className="title-block float-card">
          <h1 id="hero-title">Swaps that chase the market pay the LPs.</h1>
          <p className="lede">Each block, the hook measures how far the last one moved the price. Swaps that keep pushing that way pay a little extra to LPs; everyone else pays the LP fee.</p>
          <div className="title-actions">
            <Link to="/swap" className="btn btn-primary" viewTransition>
              Try a swap, no wallet needed
            </Link>
            <Link to="/pool/new" className="btn" viewTransition>
              Provide liquidity
            </Link>
          </div>
          <p className="title-foot">
            Tested on <b className="num">30,562</b> real Unichain swaps. Drag the last block's move along the valley, or{" "}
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
          <PriceValley params={params} measured={measured} onMeasured={setMeasured} width={width} height={height} />
        </div>

        <div className="legend float-card" role="group" aria-labelledby="legend-title" aria-live="polite">
          <div className="legend-result" data-charged={rate > 0 || undefined}>
            <p className="legend-title" id="legend-title">
              If the last block moved the price <span className="num">{fmtPct(measured, true)}</span>
            </p>
            <span className="num legend-big">{rate > 0 ? `${fmtPct(rate / BPS)} extra` : "No extra charge"}</span>
            <span>
              {rate > 0
                ? "for a swap that keeps pushing it that way, paid to LPs. A swap against it pays only the 0.045% LP fee."
                : "inside the free zone: every swap pays only the 0.045% LP fee"}
            </span>
          </div>
          <dl>
            <div>
              <dt>Price now</dt>
              <dd className="num">{data ? `${fmtPrice(displayPrice(data.u))} USDC per WETH` : <span className="skeleton" />}</dd>
            </div>
            <div>
              <dt>Last measured move</dt>
              <dd className="num">{data && ms && live !== null ? (ms.fresh ? fmtPct(live, true) : "none in the last minute") : <span className="skeleton" />}</dd>
            </div>
            <div>
              <dt>A move counts for</dt>
              <dd className="num">{data ? `${data.gap} s` : <span className="skeleton" />}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}

// Share of the one-swap charge a split keeps: Pawtom applies one rate per block, so splitting inside a block keeps
// all of it; a linear surcharge measured from a fixed anchor charges each piece by its own end point.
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
        Splitting a swap into 1 to 20 pieces in a block saves nothing with Pawtom
      </h3>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Share of the one-swap charge kept when a swap is split into up to 20 pieces in one block: Pawtom keeps 100 percent, a linear anchor surcharge falls to 52 percent">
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
        <line x1={px(1)} x2={px(20)} y1={py(1)} y2={py(1)} className="series-pawtom" />
        <text x={px(20)} y={py(1) - 10} textAnchor="end" className="series-label pawtom">Pawtom 100%</text>
        <text x={px(20)} y={py(0.5248) - 10} textAnchor="end" className="series-label">Linear surcharge 52%</text>
      </svg>
    </figure>
  );
}

function Evidence() {
  return (
    <section className="evidence" aria-labelledby="evidence-title">
      <h2 id="evidence-title">Tested on real swaps, including where it falls short</h2>
      <div className="evidence-grid">
        <SplitChart />
        <div className="evidence-facts">
          <div className="fact">
            <p className="fact-num">1.2 to 1.3×</p>
            <p>
              more charge per dollar on informed flow than on uninformed flow, across 30,562 real Unichain ETH/USDC swaps judged against Binance's
              one-second price. The previous design charged it 0.7×.
            </p>
          </div>
          <div className="fact">
            <p className="fact-num">About 1 bp</p>
            <p>extra for uninformed flow on average, against about 7 bps before, while recovering two to three times more of informed flow's profit for LPs.</p>
          </div>
          <div className="fact fact-caveat">
            <p className="fact-num">Modest by nature</p>
            <p>
              From inside a pool, informed and uninformed flow look alike: the best on-chain signals separate them only weakly. Pawtom charges the
              ones that keep pushing the market and the ones that bid to be first, and says so.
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
    </main>
  );
}
