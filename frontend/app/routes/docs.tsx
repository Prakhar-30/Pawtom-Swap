import "../styles/docs.css";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, useParams } from "react-router";
import { ADDR, EXPLORER, USDC, WETH } from "../lib/contracts";
import { DOCS, REPO, renderDoc, type TocItem } from "../lib/docs";
import { BPS, avgK, kernel } from "../lib/pawtom-math";
import { POSITION_MANAGER } from "../lib/dashboard";
import { useTheme } from "../lib/theme";
import { Pawtom } from "../components/art/Pawtom";

export const meta = ({ params }: { params: { slug?: string } }) => {
  const page = DOCS.find((d) => d.slug === (params.slug ?? ""));
  return [{ title: `${page?.title ?? "Docs"}, Pawtom docs` }];
};

/* ---------- Live widget: the charge for a move from μ, with the pool's parameters on sliders. ---------- */

function CurveWidget() {
  const [sigmaMin, setSigma] = useState(3.49); // bps per minute
  const [T, setT] = useState(60);
  const [fee, setFee] = useState(4.5);
  const [cap, setCap] = useState(40);
  const [move, setMove] = useState(15);
  const w = (sigmaMin / Math.sqrt(60)) * Math.sqrt(T) * BPS; // w = σ√T
  const z = fee * BPS;
  const span = Math.max(fee + 5 * (w / BPS), move + 4);
  const W = 640;
  const H = 220;
  const px = (b: number) => 36 + (b / span) * (W - 56);
  const py = (k: number) => H - 32 - k * (H - 64);
  const K = Array.from({ length: 161 }, (_, i) => (i / 160) * span)
    .map((b, i) => `${i ? "L" : "M"}${px(b).toFixed(1)} ${py(kernel(b * BPS - z, w)).toFixed(1)}`)
    .join("");
  const rate = cap * avgK(0, move * BPS, 0, w, z);
  const slider = (label: string, value: number, set: (v: number) => void, min: number, max: number, step: number, unit: string) => (
    <label className="w-slider">
      <span>
        {label} <b className="num">{value.toFixed(step < 1 ? 2 : 0)} {unit}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} />
    </label>
  );
  return (
    <figure className="widget">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Charge kernel for the chosen parameters">
        <rect x={px(0)} y={py(1)} width={px(fee) - px(0)} height={py(0) - py(1)} className="w-dz" />
        <line x1={px(0)} x2={px(span)} y1={py(0)} y2={py(0)} className="w-axis" />
        <line x1={px(0)} x2={px(span)} y1={py(1)} y2={py(1)} className="w-cap" />
        <path d={K} className="w-k" />
        <line x1={px(Math.min(move, span))} x2={px(Math.min(move, span))} y1={py(0)} y2={py(1)} className="w-move" />
        <text x={px(0)} y={H - 10}>μ</text>
        <text x={px(fee)} y={H - 10} textAnchor="middle">{fee.toFixed(1)}</text>
        <text x={px(span)} y={H - 10} textAnchor="end">{span.toFixed(0)} bps from μ</text>
        <text x={px(0) + 6} y={py(1) - 8}>K = 1</text>
      </svg>
      <figcaption className="w-out">
        A move of <b className="num">{move} bps</b> from μ pays <b className="num w-rate">{rate.toFixed(1)} bps</b> on top
        of the LP fee. w = σ√T = <span className="num">{(w / BPS).toFixed(2)} bps</span>.
      </figcaption>
      <div className="w-sliders">
        {slider("Move", move, setMove, 0, 60, 1, "bps")}
        {slider("σ", sigmaMin, setSigma, 0.5, 20, 0.01, "bps/min")}
        {slider("Window T", T, setT, 6, 300, 1, "s")}
        {slider("LP fee (dead zone)", fee, setFee, 0.5, 30, 0.1, "bps")}
        {slider("Cap", cap, setCap, 5, 100, 1, "bps")}
      </div>
    </figure>
  );
}

/* ---------- Pages written in TSX ---------- */

function Copy({ value }: { value: string }) {
  // Feedback at the point of action: the button itself says "Copied" for a moment.
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className="copy"
      data-done={done || undefined}
      onClick={() => {
        navigator.clipboard?.writeText(value);
        setDone(true);
      }}
      aria-label={`Copy ${value}`}
    >
      <span aria-live="polite">{done ? "Copied" : "Copy"}</span>
    </button>
  );
}

function Introduction() {
  return (
    <>
      <p className="doc-lede">
        Pawtom is a Uniswap v4 hook. It charges swaps for how far they move the pool's price away from where it was last
        measured, and pays that charge to the pool's in-range liquidity providers in the same swap.
      </p>
      <h2 id="in-one-minute">In one minute</h2>
      <ul>
        <li>At the first swap after each window (60 s by default), the hook records the price as the reference μ.</li>
        <li>Moves within the dead zone, equal to the LP fee, pay only the LP fee.</li>
        <li>Beyond it, each part of the path pays a share K = 1 − exp(−x²/2w²) of a 40 bps cap, with w = σ√T measured from the pool's own volatility.</li>
        <li>The charge is donated to in-range LPs before the swap ends. Moves back toward μ are free.</li>
        <li>Splitting a move into many swaps doesn’t lower the charge: the charge is an integral over the path.</li>
      </ul>
      <h2 id="where-next">Where next</h2>
      <ul>
        <li><Link to="/docs/mechanism">The mechanism</Link>: exact formulas, properties and the tests that check them, with a live widget.</li>
        <li><Link to="/docs/integrating">Integrating</Link>: quoting, slippage, events and the allowlist checklist for routers and indexers.</li>
        <li><Link to="/docs/contracts">Contracts</Link>: addresses on Unichain Sepolia, and a quote in a few lines of viem.</li>
        <li><Link to="/docs/audit">Internal review</Link> and <Link to="/docs/deployments">deployments</Link>: what was found and what is live.</li>
      </ul>
      <h2 id="honest-limits">Honest limits</h2>
      <p>
        The hook charges distance moved, not information. On three days of real Unichain flow, swaps that pushed the price
        away from the exchange price would have paid about twice as much per dollar as swaps that brought it back. The
        next step is a reference that tracks fair value inside the window without an oracle.
      </p>
    </>
  );
}

function Faq() {
  const qa: [string, ReactNode][] = [
    ["Do I need a wallet to use the site?", "No. Every page reads the chain directly. You can simulate any swap. A wallet is only needed to send one."],
    ["Why did my small swap pay a charge?", "The charge depends on where the price is relative to μ, not on trade size. A small swap that starts beyond the dead zone and pushes further away pays."],
    ["Why did my big swap pay nothing?", "It either stayed within the dead zone of μ, or it moved the price back toward μ. Moves toward the measured price are free."],
    ["When does μ change?", "At the first swap after the window has passed, and only while the pool has liquidity in range. There’s no timer: a quiet pool keeps its μ until someone swaps."],
    ["Where does the charge go?", "To the liquidity in range at that moment, in the same swap, through the PoolManager's donate. If no liquidity is in range, the hook holds it and donates it at the next re-measure."],
    ["Can I avoid it by splitting my trade?", "No. The charge is an integral over the price path within a window, so one swap or twenty through the same prices pay the same total."],
    ["Is this audited?", <>Internally, with 16 findings: 9 fixed, 7 acknowledged. See the <Link to="/docs/audit">internal review</Link>. There’s no external audit yet.</>],
    ["Are these real tokens?", "No. Everything runs on the Unichain Sepolia testnet with test USDC and test WETH that have no value."],
  ];
  return (
    <dl className="faq">
      {qa.map(([q, a]) => (
        <div key={q}>
          <dt>
            <h2 id={q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}>{q}</h2>
          </dt>
          <dd>{a}</dd>
        </div>
      ))}
    </dl>
  );
}

function Contracts() {
  const rows: [string, string][] = [
    ["PawtomHook v6", ADDR.hook],
    ["PoolManager", ADDR.poolManager],
    ["Swap router", ADDR.router],
    ["V4Quoter", ADDR.quoter],
    ["PositionManager", POSITION_MANAGER],
    ["Test USDC (6 decimals)", USDC.address],
    ["Test WETH (18 decimals)", WETH.address],
  ];
  return (
    <>
      <p className="doc-lede">Unichain Sepolia, chain id 1301. The main pool's key is (USDC, WETH, fee 450, tick spacing 10, PawtomHook v6).</p>
      <h2 id="addresses">Addresses</h2>
      <div className="doc-table">
        <table>
          <thead>
            <tr>
              <th>Contract</th>
              <th>Address</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, a]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>
                  <a href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer" className="mono">
                    {a}
                  </a>
                </td>
                <td>
                  <Copy value={a} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 id="quote-in-viem">Quote a swap in viem</h2>
      <p>The V4Quoter simulates the swap through the hook, so the amount it returns already includes the charge.</p>
      <pre className="code">
        <code>{`import { createPublicClient, http, parseAbi } from "viem";

const client = createPublicClient({ transport: http("https://sepolia.unichain.org") });
const quoter = "${ADDR.quoter}";
const key = {
  currency0: "${USDC.address}",
  currency1: "${WETH.address}",
  fee: 450, tickSpacing: 10,
  hooks: "${ADDR.hook}",
};

const { result } = await client.simulateContract({
  address: quoter,
  abi: parseAbi([
    "function quoteExactInputSingle(((address,address,uint24,int24,address) poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData)) returns (uint256 amountOut, uint256 gasEstimate)",
  ]),
  functionName: "quoteExactInputSingle",
  args: [{ poolKey: key, zeroForOne: true, exactAmount: 1_000n * 10n ** 6n, hookData: "0x" }],
});
// result[0]: WETH out for 1,000 USDC in, after the Pawtom charge`}</code>
      </pre>
      <p>
        Source: <a href={REPO} target="_blank" rel="noreferrer">{REPO.replace("https://", "")}</a>
      </p>
    </>
  );
}

/* ---------- Shell ---------- */

function useActiveHeading(ids: string[]) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: "-80px 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ids]);
  return active;
}

/** The docs' own header: the docs are a separate area, kept apart from the app's navigation. */
function DocsHeader() {
  const { theme, toggle } = useTheme();
  return (
    <header className="docs-header">
      <Link to="/docs" className="brand" aria-label="Pawtom docs home">
        <Pawtom size={24} />
        <span className="wordmark" translate="no">Pawtom</span>
        <span className="docs-label">Docs</span>
      </Link>
      <div className="docs-header-right">
        <button type="button" className="icon-btn" onClick={toggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
            {theme === "dark" ? (
              <path d="M12 4V2M12 22v-2M4 12H2m20 0h-2M6.3 6.3 4.9 4.9m14.2 14.2-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            ) : (
              <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            )}
          </svg>
        </button>
        <Link to="/swap" className="btn btn-primary btn-sm" viewTransition>
          Open the app
        </Link>
      </div>
    </header>
  );
}

export default function Docs() {
  const { slug = "" } = useParams();
  const page = DOCS.find((d) => d.slug === slug) ?? DOCS[0];
  const rendered = useMemo(() => (page.md && page.source ? renderDoc(page.md, page.source) : null), [page]);
  const [toc, setToc] = useState<TocItem[]>([]);
  useEffect(() => {
    if (rendered) setToc(rendered.toc);
    else {
      // TSX pages: read their h2s from the DOM.
      const hs = [...document.querySelectorAll<HTMLElement>(".doc-body h2[id]")];
      setToc(hs.map((h) => ({ id: h.id, text: h.textContent ?? "", depth: 2 })));
    }
  }, [rendered, page.slug]);
  const active = useActiveHeading(useMemo(() => toc.map((t) => t.id), [toc]));
  const groups = ["Start", "Mechanism", "Build", "Trust"] as const;

  return (
    <>
    <DocsHeader />
    <main id="main" className="docs">
      <nav className="docs-nav" aria-label="Docs">
        {groups.map((g) => (
          <div key={g} className="nav-group">
            <p className="nav-group-title">{g}</p>
            {DOCS.filter((d) => d.group === g).map((d) => (
              <NavLink key={d.slug} to={d.slug ? `/docs/${d.slug}` : "/docs"} end viewTransition className="nav-link">
                {d.title}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <article className="doc">
        <h1>{page.title}</h1>
        {page.source ? (
          <p className="doc-source">
            From <a href={`${REPO}/blob/main/${page.source}`} target="_blank" rel="noreferrer" className="mono">{page.source}</a> in the repository.
          </p>
        ) : null}
        {page.slug === "mechanism" ? <CurveWidget /> : null}
        <div className="doc-body">
          {rendered ? (
            <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
          ) : page.slug === "faq" ? (
            <Faq />
          ) : page.slug === "contracts" ? (
            <Contracts />
          ) : (
            <Introduction />
          )}
        </div>
      </article>
      <nav className="docs-toc" aria-label="On this page">
        {toc.length ? (
          <>
            <p className="nav-group-title">On this page</p>
            <ul className="scroll-mask">
              {toc.map((t) => (
                <li key={t.id} data-depth={t.depth}>
                  <a href={`#${t.id}`} data-active={active === t.id || undefined}>
                    {t.text}
                  </a>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </nav>
    </main>
    </>
  );
}
