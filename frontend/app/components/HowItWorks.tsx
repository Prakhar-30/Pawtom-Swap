import { useEffect, useRef, useState } from "react";
import { BeatMeasurement, BeatPayment, BeatUncertainty, type BeatState } from "./art/Story";

// How it works: three steps side by side (stacked on phones). Each figure plays from idle to active whenever it comes
// on screen (and resets when it leaves); nothing is pinned or scroll-driven, so every step is readable on its own.

const STEPS = [
  {
    Art: BeatMeasurement,
    kicker: "Schrödinger",
    title: "The hook measures the price once per window",
    body: "At the first swap after each window, the hook records the pool price as the reference μ. Until the next window, μ stays put, whatever trades do.",
  },
  {
    Art: BeatUncertainty,
    kicker: "Heisenberg",
    title: "The dead zone: normal drift is free",
    body: "Over a window of T seconds, a normal move is about w = σ√T, from the pool's own volatility. Moves inside the dead zone, equal to the 4.5 bps LP fee, pay nothing extra.",
  },
  {
    Art: BeatPayment,
    kicker: "Uniswap v4",
    title: "Moves beyond it pay LPs, in the same swap",
    body: "The charge rises with distance from μ, capped at 40 bps. The hook takes it in afterSwap and donates it to the liquidity in range before the swap ends.",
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
