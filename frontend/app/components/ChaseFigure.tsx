import "../styles/chase.css";

// The idea in one picture: the price jumps in a block; from there, a swap that chases the jump pays a little extra
// to LPs, and a swap that goes against it pays the normal fee. Labels are HTML so they stay readable at any width.
const W = 640;
const H = 380;
const COLS = 6;
const bw = W / COLS;
const NOW = { x: bw * 4, y: 168 };

const before = `M0 262H${bw}V256H${bw * 2}V266H${bw * 3}V258`;
const jump = `M${bw * 3} 258H${bw * 3 + bw * 0.45}V${NOW.y}H${NOW.x}`;
const chase = `M${NOW.x} ${NOW.y}C${NOW.x + 60} ${NOW.y} ${NOW.x + 90} 92 ${W - 36} 84`;
const against = `M${NOW.x} ${NOW.y}C${NOW.x + 60} ${NOW.y} ${NOW.x + 90} 248 ${W - 36} 256`;

const pos = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

export function ChaseFigure() {
  return (
    <figure className="chase" aria-labelledby="chase-cap">
      <div className="chase-plot">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden>
          <defs>
            <marker id="chase-head-lp" viewBox="0 0 10 10" refX="7" refY="5" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="18" orient="auto">
              <path d="M0 0L10 5L0 10Z" className="chase-head-lp" />
            </marker>
            <marker id="chase-head-ink" viewBox="0 0 10 10" refX="7" refY="5" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="18" orient="auto">
              <path d="M0 0L10 5L0 10Z" className="chase-head-ink" />
            </marker>
          </defs>
          <rect x={bw * 3} y={0} width={bw} height={H} className="chase-block" />
          {Array.from({ length: COLS - 1 }, (_, i) => (
            <line key={i} x1={bw * (i + 1)} x2={bw * (i + 1)} y1={0} y2={H} className="chase-sep" />
          ))}
          <path d={before} className="chase-price" />
          <path d={jump} className="chase-jump" />
          <path d={chase} className="chase-chase" markerEnd="url(#chase-head-lp)" />
          <path d={against} className="chase-against" markerEnd="url(#chase-head-ink)" />
          <circle cx={NOW.x} cy={NOW.y} r={7} className="chase-now" />
        </svg>
        <span className="chase-tag chase-tag-jump" style={pos(bw * 3.5, H - 40)}>
          The market jumps
        </span>
        <span className="chase-tag chase-tag-chase" style={pos(W - 36, 84)}>
          Chase it: <b>pay a little extra to LPs</b>
        </span>
        <span className="chase-tag chase-tag-against" style={pos(W - 36, 256)}>
          Go against it: <b>normal fee</b>
        </span>
      </div>
      <figcaption id="chase-cap" className="chase-cap">
        Each block, Pawtom measures the last move. Swaps that keep pushing it pay LPs for the risk they bring.
      </figcaption>
      <dl className="chase-facts">
        <div>
          <dt>Every swap pays</dt>
          <dd className="num">0.045%</dd>
          <dd className="chase-fact-note">the LP fee</dd>
        </div>
        <div>
          <dt>Chasing adds</dt>
          <dd className="num chase-fact-lp">up to 0.02%</dd>
          <dd className="chase-fact-note">all of it to LPs</dd>
        </div>
        <div>
          <dt>A move counts for</dt>
          <dd className="num">60 s</dd>
          <dd className="chase-fact-note">then every swap is back to the LP fee</dd>
        </div>
      </dl>
    </figure>
  );
}
