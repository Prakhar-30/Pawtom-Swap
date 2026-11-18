import { useEffect, useMemo, useRef, useState } from "react";
import { blobField, contourLoops, contourPath, sampleField, type Blob } from "../lib/contours";

// How it works: one diagram that advances through three beats as the reader scrolls. The cat is a level set of a
// field blending two poses, curled asleep and sitting alert: that blend is the superposition. Measuring collapses it.

const SIT: Blob[] = [
  { x: 0.62, y: 0.27, sx: 0.075, sy: 0.064 },
  { x: 0.57, y: 0.185, sx: 0.02, sy: 0.045, rot: -0.32 },
  { x: 0.67, y: 0.185, sx: 0.02, sy: 0.045, rot: 0.32 },
  { x: 0.6, y: 0.37, sx: 0.04, sy: 0.05 },
  { x: 0.56, y: 0.52, sx: 0.085, sy: 0.12 },
  { x: 0.5, y: 0.68, sx: 0.11, sy: 0.08 },
  { x: 0.62, y: 0.7, sx: 0.02, sy: 0.075 },
  { x: 0.665, y: 0.7, sx: 0.02, sy: 0.07 },
  { x: 0.36, y: 0.77, sx: 0.09, sy: 0.02, rot: 0.25 },
  { x: 0.27, y: 0.7, sx: 0.018, sy: 0.055, rot: 0.25 },
];
const CURL: Blob[] = [
  { x: 0.45, y: 0.71, sx: 0.16, sy: 0.07 },
  { x: 0.69, y: 0.63, sx: 0.07, sy: 0.06 },
  { x: 0.655, y: 0.55, sx: 0.02, sy: 0.042, rot: -0.15 },
  { x: 0.725, y: 0.555, sx: 0.02, sy: 0.042, rot: 0.35 },
  { x: 0.62, y: 0.7, sx: 0.05, sy: 0.04 },
  { x: 0.33, y: 0.79, sx: 0.1, sy: 0.02, rot: -0.2 },
  { x: 0.52, y: 0.8, sx: 0.11, sy: 0.019, rot: 0.05 },
  { x: 0.66, y: 0.775, sx: 0.03, sy: 0.017, rot: -0.3 },
];

const STEPS = [
  {
    title: "Schrödinger: the price is measured, then left alone",
    body: "At the first swap after each window, the hook records the pool's price as the reference μ. Until the next measurement, μ does not move, whatever trades do.",
  },
  {
    title: "Heisenberg: a band of normal moves",
    body: "Prices drift. Over a window of T seconds a normal move is about w = σ√T, measured from the pool's own volatility. Moves within the dead zone, equal to the LP fee, pay nothing extra.",
  },
  {
    title: "Uniswap v4: the charge goes to LPs in the same swap",
    body: "A swap that pushes the price beyond the dead zone pays a share that rises with distance, capped at 40 bps. The hook takes it in afterSwap and donates it to in-range liquidity before the swap ends.",
  },
];

function useBlend(target: number) {
  const [v, setV] = useState(target);
  const raf = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setV(target);
      return;
    }
    const start = performance.now();
    const from = v;
    const dur = 900;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - k, 4); // strong ease-out; interruptible: a new target restarts from where it is
      setV(from + (target - from) * e);
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return v;
}

function pose(blobs: Blob[]) {
  const field = sampleField(110, 110, blobField(blobs));
  return {
    fill: contourLoops(field, 0.5, 400, 400),
    lines: [0.2, 0.3, 0.4].map((l) => contourPath(field, l, 400, 400)),
  };
}

function Cat({ measured }: { measured: number }) {
  // Superposed: both poses at once, each half there. Measured: the alert pose alone, solid.
  const [sit, curl] = useMemo(() => [pose(SIT), pose(CURL)], []);
  // Each pose is its own outline, so the superposed state reads as two cats at once, not one lump.
  const layer = (p: ReturnType<typeof pose>, outline: number, fill: number) => (
    <g>
      <path d={p.fill} className="cat-fill" fillRule="evenodd" style={{ opacity: fill }} />
      <path d={p.fill} className="cat-outline" style={{ opacity: outline }} />
      {p.lines.map((d, i) => (
        <path key={i} d={d} className="cat-line" style={{ opacity: outline * 0.7 }} />
      ))}
    </g>
  );
  return (
    <g>
      {layer(curl, 1 - measured, 0)}
      {layer(sit, 1, 0.9 * measured)}
    </g>
  );
}

function Band() {
  // A price axis: μ, the dead zone, and the bell of normal moves.
  const xs = Array.from({ length: 121 }, (_, i) => (i - 60) / 60);
  const bell = (s: number) =>
    xs.map((x, i) => `${i ? "L" : "M"}${(200 + x * 170).toFixed(1)} ${(300 - 150 * Math.exp(-(x * x) / (2 * s * s))).toFixed(1)}`).join("");
  return (
    <g className="band">
      <rect x={200 - 0.32 * 170} y={120} width={0.64 * 170} height={180} className="dz" />
      <path d={bell(0.24)} className="bell" />
      <path d={bell(0.24) + `L${200 + 170} 300L${200 - 170} 300Z`} className="bell-fill" />
      <line x1={20} x2={380} y1={300} y2={300} className="axis" />
      <path d="M200 312 l8 14 h-16 Z" className="mu" />
      <text x={200} y={346} textAnchor="middle">μ</text>
      <line x1={200} x2={200 + 0.24 * 170} y1={214} y2={214} className="wbar" />
      <text x={200 + 0.24 * 170 + 8} y={218}>w</text>
      <text x={200} y={110} textAnchor="middle" className="sub">dead zone</text>
    </g>
  );
}

function Flow() {
  return (
    <g className="flow">
      <line x1={20} x2={380} y1={250} y2={250} className="axis" />
      <rect x={200 - 54} y={150} width={108} height={100} className="dz" />
      <path d="M200 262 l8 14 h-16 Z" className="mu" />
      <path d="M200 230 H340" className="swap" markerEnd="url(#arrow)" />
      <path d="M254 230 H340" className="swap-charged" />
      <path d="M300 222 C300 170 260 120 200 96" className="donate" markerEnd="url(#arrow-lp)" />
      <rect x={60} y={62} width={280} height={30} rx={6} className="lp" />
      <text x={200} y={82} textAnchor="middle" className="lp-label">in-range liquidity</text>
      <text x={300} y={278} textAnchor="middle" className="sub">charged part</text>
    </g>
  );
}

export function Beats() {
  const [active, setActive] = useState(-1); // -1: not yet reached, the cat is still superposed
  const refs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  const measured = useBlend(active === 0 ? 1 : 0);

  return (
    <section className="beats" id="how" aria-labelledby="how-title">
      <h2 id="how-title" className="visually-hidden">How it works</h2>
      <div className="beats-figure" aria-hidden>
        <svg viewBox="0 0 400 400">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0 L10 5 L0 10 Z" fill="var(--ink-2)" />
            </marker>
            <marker id="arrow-lp" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0 L10 5 L0 10 Z" fill="var(--lp)" />
            </marker>
          </defs>
          <g style={{ opacity: active <= 0 ? 1 : 0 }} className="beat-layer">
            <Cat measured={measured} />
          </g>
          <g style={{ opacity: active === 1 ? 1 : 0 }} className="beat-layer">
            <Band />
          </g>
          <g style={{ opacity: active === 2 ? 1 : 0 }} className="beat-layer">
            <Flow />
          </g>
        </svg>
      </div>
      <ol className="beats-steps">
        {STEPS.map((s, i) => (
          <li key={s.title} data-step={i} ref={(el) => void (refs.current[i] = el)} data-active={active === i || undefined}>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
