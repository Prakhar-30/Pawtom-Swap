import { useEffect, useRef } from "react";

// The core idea as one large statement. Words start muted and turn to full ink one at a time, in reading order, as
// they cross the middle of the screen. Under reduced motion every word is simply at full ink.

const LINES = ["Small moves pay the LP fee.", "Moves that drag the price away", "pay the LPs."];

export function Tagline() {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const words = [...root.querySelectorAll<HTMLElement>(".tg-w")];
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      words.forEach((w) => (w.dataset.on = ""));
      return;
    }
    // A word lights when it crosses the band 40% from the bottom; once lit it stays lit.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            (e.target as HTMLElement).dataset.on = "";
            io.unobserve(e.target);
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
    </section>
  );
}
