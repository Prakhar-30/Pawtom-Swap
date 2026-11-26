import { useEffect, useRef, useState } from "react";
import { BeatMeasurement, BeatPayment, BeatUncertainty, type BeatState } from "./art/Story";

// How it works: three steps side by side (stacked on phones). Each figure plays from idle to active whenever it comes
// on screen (and resets when it leaves); nothing is pinned or scroll-driven, so every step is readable on its own.

const STEPS = [
  {
    Art: BeatMeasurement,
    kicker: "Schrödinger",
    title: "The hook measures every block's move",
    body: "At the first swap of each block, the hook measures how far the last block that traded moved the price. Every swap in the block faces that one measurement, for up to a minute.",
  },
  {
    Art: BeatUncertainty,
    kicker: "Heisenberg",
    title: "The dead zone: quiet blocks are free",
    body: "A move inside the 0.5 bps dead zone is not a trend, so nothing extra is due. Beyond it the charge builds at the pace of the pool's own volatility σ, measured from the same block moves.",
  },
  {
    Art: BeatPayment,
    kicker: "Uniswap v4",
    title: "Swaps that chase the move pay LPs, in the same swap",
    body: "A swap that keeps pushing the price the same way pays up to 2 bps; a swap against it pays only the LP fee. The hook takes the charge in afterSwap and donates it to the liquidity in range before the swap ends.",
  },
] as const;

function Step({ step, i }: { step: (typeof STEPS)[number]; i: number }) {
  const ref = useRef<HTMLLIElement>(null);
  const [state, setState] = useState<BeatState>("idle");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Plays every time it comes into view, and resets once it has left, so scrolling back plays it again.
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.intersectionRatio >= 0.55) setState("active");
        else if (!e.isIntersecting) setState("idle");
      },
      { threshold: [0, 0.55] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const { Art } = step;
  return (
    <li ref={ref} className="hiw-step">
      <div className="hiw-art">
        <Art size={480} state={state} />
      </div>
      <p className="hiw-kicker">
        <span className="hiw-n num">{i + 1}</span> {step.kicker}
      </p>
      <h3>{step.title}</h3>
      <p className="hiw-body">{step.body}</p>
    </li>
  );
}

export function HowItWorks() {
  return (
    <section className="hiw" id="how" aria-labelledby="how-title">
      <h2 id="how-title">How the charge works, in three steps</h2>
      <ol className="hiw-steps">
        {STEPS.map((s, i) => (
          <Step key={s.kicker} step={s} i={i} />
        ))}
      </ol>
    </section>
  );
}
