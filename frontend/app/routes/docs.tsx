import "../styles/docs.css";

import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { Link, NavLink, useParams } from "react-router";
import { ADDR, EXPLORER, USDC, WETH } from "../lib/contracts";
import { DOCS, REPO, renderDoc, type TocItem } from "../lib/docs";
import { FAQ, faqId } from "../lib/faq";
import { codeBlockHtml } from "../lib/highlight";
import restoringFlowSrc from "../../../examples/strategies/restoring-flow.ts?raw";
import { BPS, kernel, momentumRate } from "../lib/pawtom-math";
import { POSITION_MANAGER } from "../lib/dashboard";
import { ThemeToggle } from "../components/ThemeToggle";
import { CatO, Wordmark } from "../components/art/Logo";
import { SwapSequence } from "../components/art/SwapSequence";
import { DevTools } from "../components/DevToolsDoc";

export const meta = ({ params }: { params: { slug?: string } }) => {
  const page = DOCS.find((d) => d.slug === (params.slug ?? ""));
  return [{ title: `${page?.title ?? "Docs"}, Pawtom docs` }];
};

/* ---------- Live widget: the momentum charge for a measured move, with the pool's parameters on sliders. ---------- */

function CurveWidget() {
  const [sigmaS, setSigma] = useState(0.9); // bps per second
  const [kW, setKW] = useState(1.1);
  const [fee, setFee] = useState(4.5);
  const [cap, setCap] = useState(2);
  const [move, setMove] = useState(1.5);
  const w = kW * sigmaS * BPS; // w = kW * sigma
  const zBps = 0.111 * fee; // z = kZ * fee
  const z = zBps * BPS;
  const span = Math.max(zBps + 5 * (w / BPS), move + 1);
  const W = 640;
  const H = 220;
  const px = (b: number) => 36 + (b / span) * (W - 56);
  const py = (k: number) => H - 32 - k * (H - 64);
  const K = Array.from({ length: 161 }, (_, i) => (i / 160) * span)
    .map((b, i) => `${i ? "L" : "M"}${px(b).toFixed(1)} ${py(kernel(b * BPS - z, w)).toFixed(1)}`)
    .join("");
  const rate = momentumRate(move * BPS, w, z, cap * BPS) / BPS; // bps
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
        <rect x={px(0)} y={py(1)} width={px(zBps) - px(0)} height={py(0) - py(1)} className="w-dz" />
        <line x1={px(0)} x2={px(span)} y1={py(0)} y2={py(0)} className="w-axis" />
        <line x1={px(0)} x2={px(span)} y1={py(1)} y2={py(1)} className="w-cap" />
        <path d={K} className="w-k" />
        <line x1={px(Math.min(move, span))} x2={px(Math.min(move, span))} y1={py(0)} y2={py(1)} className="w-move" />
        <text x={px(0)} y={H - 10}>0</text>
        <text x={px(zBps)} y={H - 10} textAnchor="middle">{zBps.toFixed(1)}</text>
        <text x={px(span)} y={H - 10} textAnchor="end">{span.toFixed(0)} bps moved in the last block</text>
        <text x={px(0) + 6} y={py(1) - 8}>K = 1</text>
      </svg>
      <figcaption className="w-out">
        After a block that moved the price <b className="num">{move} bps</b>, a swap that continues it pays{" "}
        <b className="num w-rate">{rate.toFixed(2)} bps</b> on top of the LP fee. w = k<sub>W</sub>·σ ={" "}
        <span className="num">{(w / BPS).toFixed(2)} bps</span>, dead zone <span className="num">{zBps.toFixed(2)} bps</span>.
      </figcaption>
      <div className="w-sliders">
        {slider("Last block's move", move, setMove, 0, 10, 0.1, "bps")}
        {slider("σ", sigmaS, setSigma, 0.1, 5, 0.01, "bps/s")}
        {slider("Width k_W", kW, setKW, 0.2, 5, 0.1, "")}
        {slider("LP fee", fee, setFee, 0.5, 30, 0.1, "bps")}
        {slider("Cap", cap, setCap, 0.5, 10, 0.5, "bps")}
      </div>
    </figure>
  );
}

/* ---------- Pages written in TSX ---------- */

/** An editor-style code block from TSX pages, the same markup the Markdown pages get. */
function CodeBlock({ code, lang, file }: { code: string; lang: string; file?: string }) {
  return <div dangerouslySetInnerHTML={{ __html: codeBlockHtml(code, lang, file) }} />;
}

/** Copy buttons inside code blocks: one listener for the page; the button says "Copied" for a moment. */
function onCodeCopy(e: MouseEvent) {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".cb-copy");
  if (!btn) return;
  navigator.clipboard?.writeText(btn.dataset.code ?? "").then(() => {
    btn.textContent = "Copied";
    btn.dataset.done = "";
    setTimeout(() => {
      btn.textContent = "Copy";
      delete btn.dataset.done;
    }, 1600);
  });
}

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
        Pawtom is a Uniswap v4 hook. It charges the swaps that keep pushing the price the way the last block moved it,
        and the swaps that bid to be first in a block, and pays both charges to the pool’s in-range liquidity providers in
        the same swap. No oracle, keeper or auction is involved.
      </p>
      <h2 id="in-one-minute">In one minute</h2>
      <ul>
        <li>At the first swap of each block, the hook measures how far the last block that traded moved the price.</li>
        <li>A swap that continues that move pays a share K = 1 − exp(−x²/2w²) of a 2 bps cap, where x is the move beyond a 0.5 bps dead zone and w comes from the pool’s own volatility.</li>
        <li>A swap against the move, or after a quiet block, or once the move is over a minute old, pays only the LP fee.</li>
        <li>A transaction that bids a priority fee above 0.1 gwei also pays 10 bps of each swap per gwei above it, capped at 0.1%. The app always bids below it.</li>
        <li>Swaps in one block share one measurement, so splitting a swap inside a block saves nothing; walking a move across blocks pays at every step.</li>
      </ul>
      <SwapSequence />
      <h2 id="where-next">Where next</h2>
      <ul>
        <li><Link viewTransition to="/docs/mechanism">The mechanism</Link>: exact formulas, properties and the tests that check them, with a live widget.</li>
        <li><Link viewTransition to="/docs/integrating">Integrating</Link>: quoting, slippage, events and the allowlist checklist for routers and indexers.</li>
        <li><Link viewTransition to="/docs/developer-tools">Developer tools</Link>: the SDK and MCP server on npm, a Claude skill, a read API and the judge, with step-by-step setup and a live quote.</li>
        <li><Link viewTransition to="/docs/contracts">Contracts</Link>: addresses on Unichain Sepolia, and a quote in a few lines of viem.</li>
        <li><Link viewTransition to="/docs/strategies">Strategy examples</Link>: a restoring-flow trader you can run, and patient execution across blocks.</li>
        <li><Link viewTransition to="/docs/audit">Internal review</Link> and <Link viewTransition to="/docs/deployments">deployments</Link>: what was found and what is live.</li>
      </ul>
      <h2 id="honest-limits">Honest limits</h2>
      <p>
        From inside a pool, informed and uninformed flow look alike: on 30,562 real Unichain swaps the best on-chain signals separate them only weakly.
        Pawtom’s charges fall on informed flow 1.2 to 1.3 times as heavily per dollar as on uninformed flow, recover 13 to 17% of informed flow’s
        profit for LPs, and add about 1 bp for everyone else. That is a measured improvement on the previous design, not a cure for LVR.
      </p>
    </>
  );
}

function Faq() {
  return (
    <dl className="faq">
      {FAQ.map(({ q, a }) => (
        <div key={q}>
          <dt>
            <h2 id={faqId(q)}>{q}</h2>
          </dt>
          <dd>{a}</dd>
        </div>
      ))}
    </dl>
  );
}

function Contracts() {
  const rows: [string, string][] = [
    ["PawtomHook v8", ADDR.hook],
    ["PoolManager", ADDR.poolManager],
    ["Swap router", ADDR.router],
    ["V4Quoter", ADDR.quoter],
    ["PositionManager", POSITION_MANAGER],
    ["Test USDC (6 decimals)", USDC.address],
    ["Test WETH (18 decimals)", WETH.address],
  ];
  return (
    <>
      <p className="doc-lede">Unichain Sepolia, chain id 1301. The main pool's key is (USDC, WETH, fee 450, tick spacing 20, PawtomHook v8).</p>
      <h2 id="addresses">Addresses</h2>
      <div className="doc-table">
        <table>
          <thead>
            <tr>
              <th>Contract</th>
              <th>Address</th>
              <th>
                <span className="visually-hidden">Copy</span>
              </th>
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
      <CodeBlock lang="ts" file="quote.ts" code={`import { createPublicClient, http, parseAbi } from "viem";

const client = createPublicClient({ transport: http("https://sepolia.unichain.org") });
const quoter = "${ADDR.quoter}";
const key = {
  currency0: "${USDC.address}",
  currency1: "${WETH.address}",
  fee: 450, tickSpacing: 20,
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
// result[0]: WETH out for 1,000 USDC in, after the Pawtom charge`} />
      <p>
        Source: <a href={REPO} target="_blank" rel="noreferrer">{REPO.replace("https://", "")}</a>
      </p>
    </>
  );
}

/* ---------- Strategy examples ---------- */

const SLICE_SRC = `// Patient execution: one slice per block, each slice small enough that the block's move stays inside the
// dead zone (z = 0.111 x the LP fee, ~0.5 bps), so the next slice faces no measured move and pays only the LP fee.
// L: in-range liquidity, u: pool log-price, z: dead zone (log units, as in restoring-flow.ts).
function sliceUsdc(L: number, u: number, z: number): number {
  const s0 = Math.exp(u / 2);
  const s1 = Math.exp((u - 0.9 * z) / 2); // selling USDC (token0) lowers u; stay 10% inside the dead zone
  const rawIn = (L * (1 / s1 - 1 / s0)) / (1 - 450 / 1e6); // gross of the 4.5 bps LP fee
  return rawIn / 1e6;
}`;

function Strategies() {
  return (
    <>
      <p className="doc-lede">
        Two strategies that follow from how the charge works, with code you can run against the testnet pool. Both use the properties in{" "}
        <Link viewTransition to="/docs/mechanism">the mechanism</Link>: only swaps that continue the last block’s measured move are charged, and only
        when that move is beyond the dead zone and under a minute old.
      </p>

      <h2 id="restoring-flow">Restoring flow: trade against the last move</h2>
      <p>
        When the pool has been pushed away from where your outside price says it should be, pulling it back usually goes against the move that pushed
        it, and a swap against the measured move pays the LP fee and nothing else. If it does continue the move, the hook’s own{" "}
        <code>momentumRates()</code> says what it costs, so you can decide with the real number.
      </p>
      <ol>
        <li>Read the pool price u, the in-range liquidity and the hook’s <code>momentumRates()</code>, at one block.</li>
        <li>Take your reference price as the target, and the direction that moves the pool toward it.</li>
        <li>Skip unless the gap beats the 4.5 bps LP fee, plus that direction’s momentum rate, by a margin.</li>
        <li>Size the swap from the in-range liquidity, quote it through the hook with the V4Quoter, and send it only when asked, with a priority fee below 0.1 gwei.</li>
      </ol>
      <CodeBlock lang="ts" file="examples/strategies/restoring-flow.ts" code={restoringFlowSrc} />
      <CodeBlock
        lang="bash"
        code={`cd examples/strategies
npm install
REFERENCE_PRICE=3010.5 node restoring-flow.ts                    # dry run
REFERENCE_PRICE=3010.5 PRIVATE_KEY=0x… node restoring-flow.ts --send`}
      />
      <p>
        It runs on Node 22.18 or 23.6 and later, which run TypeScript directly. The reference price is yours to supply: on testnet there is no outside market,
        so pass the price you want to test against.
      </p>

      <h2 id="patient-execution">Patient execution: slices the hook does not count as a move</h2>
      <p>
        Inside a block, splitting saves nothing: every swap in the block faces the same measurement. Across blocks, each block’s net move becomes the
        next block’s measurement, so pushing hard in one block makes your next slice pay. Two ways avoid it: keep each block’s move inside the dead zone
        (about 0.5 bps here), or wait more than a minute between slices so the measurement expires.
      </p>
      <p>
        That is the behaviour the mechanism is built to allow: slow, patient flow pays the LP fee, while flow that chases a move the market is making
        pays a little more to the LPs who carry it. The cost is time, and the risk that the price moves while you wait.
      </p>
      <CodeBlock lang="ts" file="slice.ts" code={SLICE_SRC} />

      <h2 id="what-does-not-work">What does not work</h2>
      <ul>
        <li>Splitting inside a block: every piece faces the same measurement and pays the same rate.</li>
        <li>Walking a large move over consecutive blocks: each step continues the previous block’s move and pays.</li>
        <li>Bidding a high priority fee to land first after a jump: the bid itself is charged, above the 0.1 gwei floor.</li>
        <li>Moving the price while the pool has no liquidity in range: such a block is never a measurement, in either direction.</li>
      </ul>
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
  return (
    <header className="docs-header">
      {/* The logo goes home (the landing page); "Docs" beside it goes to the docs home. */}
      <div className="docs-brand">
        <Link viewTransition to="/" className="brand" aria-label="Pawtom home">
          <Wordmark className="wordmark-sm" />
          <span className="brand-icon">
            <CatO size={28} />
          </span>
        </Link>
        <Link viewTransition to="/docs" className="docs-label">
          Docs
        </Link>
      </div>
      <div className="docs-header-right">
        <ThemeToggle />
        <Link to="/swap" className="btn btn-primary btn-sm" viewTransition>
          Launch app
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
        <div className="doc-body" onClick={onCodeCopy}>
          {rendered ? (
            <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
          ) : page.slug === "faq" ? (
            <Faq />
          ) : page.slug === "developer-tools" ? (
            <DevTools />
          ) : page.slug === "contracts" ? (
            <Contracts />
          ) : page.slug === "strategies" ? (
            <Strategies />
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
