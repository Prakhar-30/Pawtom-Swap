import "../styles/chase.css";

// The idea in one picture: the price jumps in a block; from there, a swap that chases the jump pays a little extra
// to LPs, and a swap that goes against it pays the normal fee. Labels are HTML so they stay readable at any width.
const W = 640;
const H = 380;
const COLS = 6;
const bw = W / COLS;
const NOW = { x: bw * 3, y: 168 };

const before = `M0 262H${bw}V254H${bw * 2}V258`;
const jump = `M${bw * 2} 258H${bw * 2.45}V${NOW.y}H${NOW.x}`;
// The next block, two ways: the price steps on up (the swap chases the jump) or back down (it goes against it).
const SPLIT = bw * 3.3;
const UP = 96;
const DOWN = 244;
const END = W - 8;
const chase = `M${NOW.x} ${NOW.y}H${SPLIT}V${UP}H${END}`;
const against = `M${SPLIT} ${NOW.y}V${DOWN}H${END}`;
// What the chasing swap leaves behind: a small stack of coins on its ledge, for LPs.
const COINS = [0, 1, 2].map((i) => ({ cx: SPLIT + 46, cy: UP - 9 - i * 8 }));

const pos = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

export function ChaseFigure() {
  return (
    <figure className="chase" aria-labelledby="chase-cap">
      <div className="chase-plot">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden>
          <rect x={bw * 2} y={0} width={bw} height={H} className="chase-block" />
          {Array.from({ length: COLS - 1 }, (_, i) => (
            <line key={i} x1={bw * (i + 1)} x2={bw * (i + 1)} y1={0} y2={H} className="chase-sep" />
          ))}
          <path d={before} className="chase-price" />
          <path d={jump} className="chase-jump" />
          <path d={chase} className="chase-chase" />
          <path d={against} className="chase-against" />
          <g className="chase-coins">
            {COINS.map((c) => (
              <ellipse key={c.cy} cx={c.cx} cy={c.cy} rx={13} ry={5} />
            ))}
          </g>
          <circle cx={NOW.x} cy={NOW.y} r={7} className="chase-now" />
        </svg>
        <span className="chase-tag chase-tag-jump" style={pos(bw * 2.5, 22)}>
          The market jumps
        </span>
        <span className="chase-tag chase-tag-chase" style={pos(END, UP)}>
          Chase it: <b>pay a little extra to LPs</b>
        </span>
        <span className="chase-tag chase-tag-against" style={pos(END, DOWN)}>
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
