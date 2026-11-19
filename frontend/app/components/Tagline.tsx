import { useEffect, useRef, useState } from "react";
import { catMood } from "../lib/companion";

// The core idea as one large statement. Words start muted and turn to full ink one at a time, in reading order, as
// they cross the middle of the screen. When the last word lights, the companion cat sitting beside it is measured:
// the idea lands. Under reduced motion every word is simply at full ink.

const LINES = ["Small moves pay the LP fee.", "Moves that drag the price away", "pay the LPs."];

export function Tagline() {
  const ref = useRef<HTMLParagraphElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done) catMood("happy");
  }, [done]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const words = [...root.querySelectorAll<HTMLElement>(".tg-w")];
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      words.forEach((w) => (w.dataset.on = ""));
      setDone(true);
      return;
    }
    // A word lights when it crosses the band 40% from the bottom; once lit it stays lit.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            (e.target as HTMLElement).dataset.on = "";
            io.unobserve(e.target);
            if (e.target === words.at(-1)) setTimeout(() => setDone(true), 400);
          }
      },
      { rootMargin: "0px 0px -40% 0px" },
    );
    words.forEach((w) => io.observe(w));
    return () => io.disconnect();
  }, []);
  let n = 0;
  return (
    <section className="tagline" aria-label="The idea in one line">
      <p ref={ref} className="tg-text">
        {LINES.map((line, li) => (
          <span key={li} className="tg-line">
            {line.split(" ").map((w, wi) => (
              <span key={wi} className="tg-w" style={{ transitionDelay: `${(n++ % 6) * 40}ms` }}>
                {w}{" "}
              </span>
            ))}
          </span>
        ))}
      </p>
      {/* The companion cat comes here while the band is on screen, and is measured when the statement lands. */}
      <div className="tg-cat" data-cat-slot="tagline" data-cat-tone="accent" aria-hidden />
    </section>
  );
}
