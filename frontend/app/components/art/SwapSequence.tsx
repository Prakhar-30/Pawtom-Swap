// One swap through the Pawtom hook, as a sequence: who calls whom, in time order, top to bottom.
// Two focal messages only: measuring the last block (the accent: measurement) and the donation (LP green: value to LPs).
// Geometry on a 4px grid; arrows drawn before boxes; every label on an opaque mask clear of its stroke.

const W = 704;
const H = 500;
const X = { swapper: 80, pm: 252, hook: 424, lps: 620 } as const;
const BOX_W = 128;
const TOP = 16;

function Actor({ cx, name, sub, focal }: { cx: number; name: string; sub: string; focal?: boolean }) {
  return (
    <g>
      <rect x={cx - BOX_W / 2} y={TOP} width={BOX_W} height={44} rx={6} fill="var(--raised)" stroke={focal ? "var(--accent-text)" : "var(--line-strong)"} strokeWidth={focal ? 1.5 : 1} />
      <text x={cx} y={TOP + 20} textAnchor="middle" className="sq-name">
        {name}
      </text>
      <text x={cx} y={TOP + 35} textAnchor="middle" className="sq-sub">
        {sub}
      </text>
    </g>
  );
}

/** A label above a horizontal message, on a mask, 6px clear of the stroke. */
function Label({ x, y, text, mono, anchor = "middle", tone, bare }: { x: number; y: number; text: string; mono?: boolean; anchor?: "start" | "middle"; tone?: "accent" | "lp"; bare?: boolean }) {
  const w = text.length * (mono ? 6.6 : 6.2) + 12;
  const rx = anchor === "middle" ? x - w / 2 : x - 6;
  return (
    <g>
      {bare ? null : <rect x={rx} y={y - 12} width={w} height={16} fill="var(--surface)" />}
      <text x={x} y={y} textAnchor={anchor} className={`sq-label${mono ? " sq-mono" : ""}${tone ? ` sq-${tone}` : ""}`}>
        {text}
      </text>
    </g>
  );
}

export function SwapSequence() {
  return (
    <div className="sq-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="sq" role="img" aria-labelledby="swap-seq-title swap-seq-desc">
        <title id="swap-seq-title">One swap through the Pawtom hook</title>
        <desc id="swap-seq-desc">
          The router calls the PoolManager; at the first swap of a block the hook measures the last block’s move and updates σ; the swap runs; the hook charges it if it continues that move, or bids above the priority floor, and donates the charge to in-range LPs; the swapper receives the output minus the charge.
        </desc>
        <defs>
          <marker id="sq-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <path d="M0 0L8 3L0 6Z" fill="var(--muted)" />
          </marker>
          <marker id="sq-arrow-accent" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <path d="M0 0L8 3L0 6Z" fill="var(--accent-text)" />
          </marker>
          <marker id="sq-arrow-lp" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
            <path d="M0 0L8 3L0 6Z" fill="var(--lp)" />
          </marker>
        </defs>

        {/* lifelines */}
        {Object.values(X).map((cx) => (
          <line key={cx} x1={cx} y1={60} x2={cx} y2={440} className="sq-life" />
        ))}

        {/* first-swap-of-block fragment, around the hook's self-message */}
        <rect x={276} y={152} width={324} height={72} rx={4} className="sq-frame" />
        <rect x={276} y={152} width={40} height={16} rx={2} fill="var(--surface)" stroke="var(--line-strong)" />
        <text x={296} y={164} textAnchor="middle" className="sq-eyebrow">
          opt
        </text>
        <text x={324} y={164} className="sq-guard">
          [new block]
        </text>

        {/* activation bars */}
        <rect x={248} y={88} width={8} height={336} className="sq-bar" />
        <rect x={420} y={128} width={8} height={88} className="sq-bar" />
        <rect x={420} y={284} width={8} height={92} className="sq-bar" />

        {/* 1. swap request */}
        <line x1={80} y1={96} x2={246} y2={96} className="sq-msg" markerEnd="url(#sq-arrow)" />
        <Label x={164} y={86} text="swap, via the router" />
        {/* 2. beforeSwap */}
        <line x1={256} y1={136} x2={418} y2={136} className="sq-msg" markerEnd="url(#sq-arrow)" />
        <Label x={337} y={126} text="beforeSwap" mono />
        {/* 3. measure the last block (focal: measurement) */}
        <path d="M428 192 H460 V208 H430" className="sq-msg sq-msg-accent" markerEnd="url(#sq-arrow-accent)" />
        <Label x={472} y={204} text="measure the last block, σ" anchor="start" tone="accent" bare />
        {/* 4. the swap runs */}
        <path d="M256 244 H288 V260 H258" className="sq-msg" markerEnd="url(#sq-arrow)" />
        <Label x={300} y={256} text="swap runs" anchor="start" />
        {/* 5. afterSwap */}
        <line x1={256} y1={292} x2={418} y2={292} className="sq-msg" markerEnd="url(#sq-arrow)" />
        <Label x={337} y={282} text="afterSwap" mono />
        {/* 6. charge */}
        <path d="M428 316 H460 V332 H430" className="sq-msg" markerEnd="url(#sq-arrow)" />
        <Label x={472} y={328} text="charge = cap × K(move)" anchor="start" />
        {/* 7. donate (focal: paid to LPs) */}
        <line x1={428} y1={368} x2={618} y2={368} className="sq-msg sq-msg-lp" markerEnd="url(#sq-arrow-lp)" />
        <Label x={523} y={358} text="donate the charge" tone="lp" />
        {/* 8. output back to the swapper */}
        <line x1={248} y1={412} x2={82} y2={412} className="sq-msg sq-return" markerEnd="url(#sq-arrow)" />
        <Label x={164} y={402} text="output − charge" />

        {/* actors last, over the lifelines */}
        <Actor cx={X.swapper} name="Swapper" sub="wallet + router" />
        <Actor cx={X.pm} name="PoolManager" sub="Uniswap v4" />
        <Actor cx={X.hook} name="Pawtom hook" sub="the move, σ, the charge" focal />
        <Actor cx={X.lps} name="LPs in range" sub="at that moment" />

        {/* legend strip */}
        <g className="sq-legend" transform="translate(16 468)">
          <line x1={0} y1={0} x2={24} y2={0} className="sq-msg" />
          <text x={32} y={4}>call</text>
          <line x1={72} y1={0} x2={96} y2={0} className="sq-msg sq-return" />
          <text x={104} y={4}>return</text>
          <line x1={160} y1={0} x2={184} y2={0} className="sq-msg sq-msg-accent" />
          <text x={192} y={4}>measurement</text>
          <line x1={284} y1={0} x2={308} y2={0} className="sq-msg sq-msg-lp" />
          <text x={316} y={4}>paid to LPs</text>
          <rect x={404} y={-6} width={24} height={12} rx={2} className="sq-frame" />
          <text x={436} y={4}>only at a block's first swap</text>
        </g>
      </svg>
    </div>
  );
}
