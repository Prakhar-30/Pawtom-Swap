import "../styles/landing.css";

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { SurveyMap, type MapParams } from "../components/SurveyMap";
import { Beats } from "../components/Beats";
import { displayPrice } from "../lib/chain";
import { BPS, chargeRate } from "../lib/pawtom-math";
import { usePool, useNow } from "../lib/usePool";

// The defaults the hook was deployed with, so the pre-rendered map is real geometry before the live read lands.
const DEFAULTS: MapParams = {
  u: 19.6240451,
  mu: 19.6240451,
  sigma: 4.5e-5,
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
const fmtBps = (b: number, sign = false) => `${sign && b > 0 ? "+" : ""}${b.toFixed(1)} bps`;

function Hero() {
  const { data } = usePool();
  const now = useNow();
  const params: MapParams = data ?? { ...DEFAULTS, lastCollapse: now - 20 };
  const [move, setMove] = useState(12);
  const { ref, width, height } = useSize<HTMLDivElement>();

  const due = now - params.lastCollapse >= params.interval;
  const mu = due ? params.u : params.mu;
  const rate = chargeRate(params.u, params.u + move * BPS, mu, params.w, params.z, params.cap);
  const fromMu = (params.u - mu) / BPS;

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-map" ref={ref}>
        <SurveyMap params={params} now={now} move={move} onMove={setMove} width={width} height={height} live={!!data} />
      </div>

      <div className="title-block">
        <h1 id="hero-title">Swaps pay for how far they move the price.</h1>
        <p className="lede">Swaps near the last measured price pay the LP fee. Moves away pay LPs.</p>
        <div className="title-actions">
          <Link to="/swap" className="btn btn-primary" viewTransition>
            Try a swap, no wallet needed
          </Link>
          <a href="#how" className="text-link">
            How it works
          </a>
        </div>
        <p className="title-foot">A Uniswap v4 hook, live on Unichain Sepolia. Drag the paw across the map.</p>
      </div>

      <aside className="legend" aria-live="polite">
        <h2 className="legend-title">Legend, live</h2>
        <dl>
          <div>
            <dt>Price</dt>
            <dd className="num">{data ? `${fmtPrice(displayPrice(params.u))} USDC per WETH` : <span className="skeleton" />}</dd>
          </div>
          <div>
            <dt>From μ</dt>
            <dd className="num">{data ? (due ? "re-measured at the next swap" : fmtBps(fromMu, true)) : <span className="skeleton" />}</dd>
          </div>
          <div>
            <dt>Your move</dt>
            <dd className="num">{fmtBps(move, true)}</dd>
          </div>
        </dl>
        <div className="legend-result" data-charged={rate > 0 || undefined}>
          <span className="num legend-big">{(rate / BPS).toFixed(1)} bps</span>
          <span>{rate > 0 ? "of the output goes to LPs, on top of the 4.5 bps LP fee" : "extra: inside the dead zone, only the LP fee"}</span>
        </div>
        <div className="legend-key" aria-hidden>
          <span><i className="k-contour" /> where the price can drift</span>
          <span><i className="k-hachure" /> where a move pays</span>
          <span><i className="k-benchmark" /> μ, the measured price</span>
        </div>
      </aside>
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
    <figure className="chart">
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
      <figcaption>A +40 bps move split into 1 to 20 swaps. Pawtom charges the path, so splitting saves nothing.</figcaption>
    </figure>
  );
}

function Evidence() {
  return (
    <section className="evidence" aria-labelledby="evidence-title">
      <h2 id="evidence-title">The evidence, including where it falls short</h2>
      <div className="evidence-grid">
        <SplitChart />
        <div className="evidence-facts">
          <div className="fact">
            <p className="fact-num num">8–10%</p>
            <p>less LP loss than a plain pool, over six years of minute data, with retail flow routed to the better price.</p>
          </div>
          <div className="fact">
            <p className="fact-num num">2,190 of 2,190</p>
            <p>daily swaps over six years, replayed through the live hook on Unichain Sepolia, matched the model; the total
              charge agreed to 100.000000%.</p>
          </div>
          <div className="fact fact-caveat">
            <p className="fact-num num">About 2×</p>
            <p>
              On real Unichain flow, swaps that pushed the price away paid about twice as much per dollar as swaps that
              brought it back. The charge measures distance, not information. Next: a reference that tracks fair value
              inside the window, without an oracle.
            </p>
          </div>
        </div>
      </div>
      <p className="evidence-more">
        <Link to="/docs">Read the mechanism and the full evidence</Link>
      </p>
    </section>
  );
}

function Close() {
  return (
    <section className="close" aria-labelledby="close-title">
      <h2 id="close-title">Start where you are</h2>
      <nav className="close-links" aria-label="Next steps">
        <Link to="/swap">Trade</Link>
        <Link to="/dashboard">Provide liquidity</Link>
        <Link to="/docs">Integrate</Link>
      </nav>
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
        <Link to="/docs">Docs</Link>
      </nav>
    </footer>
  );
}

export default function Home() {
  return (
    <main className="landing">
      <Hero />
      <Beats />
      <Evidence />
      <Close />
      <Footer />
    </main>
  );
}
