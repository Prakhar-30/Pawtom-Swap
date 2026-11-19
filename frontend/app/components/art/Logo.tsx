import { useId } from "react";

// The Pawtom logo: the word, with the split cat as its "o". The cat's left half is measured (solid ink), its right
// half still a probability (two contour lines in the accent), the same idea as the mascot. Colours come from the
// theme, so the logo follows light and dark.

const HEAD =
  "M100 70c13 0 25 2 36 7l26-30c4-4 10-2 10 3l4 54c13 15 20 33 20 52 0 46-43 62-96 62S4 202 4 156c0-19 7-37 20-52l4-54c0-5 6-7 10-3l26 30c11-5 23-7 36-7Z";

/** The cat "o" alone: the icon wherever the word won't fit (favicon, app icon, the narrowest headers). */
export function CatO({ size, title }: { size?: number; title?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg
      viewBox="0 30 200 200"
      width={size}
      height={size}
      className="cat-o"
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
    >
      <defs>
        <clipPath id={`${id}l`}>
          <rect width="100" height="240" />
        </clipPath>
        <clipPath id={`${id}r`}>
          <rect x="100" width="100" height="240" />
        </clipPath>
      </defs>
      <path d={HEAD} fill="var(--ink, currentColor)" clipPath={`url(#${id}l)`} />
      {/* measured on hover: the right half fills in, the contours give way */}
      <path d={HEAD} fill="var(--ink, currentColor)" clipPath={`url(#${id}r)`} className="cat-o-fill" />
      <g clipPath={`url(#${id}r)`} fill="none" stroke="var(--accent)" strokeWidth="14" className="cat-o-rings">
        <path d={HEAD} transform="translate(100 150) scale(.93) translate(-100 -150)" />
        <path d={HEAD} transform="translate(100 150) scale(.6) translate(-100 -150)" />
      </g>
      <circle cx="62" cy="150" r="13" fill="var(--bg)" />
      <circle cx="138" cy="150" r="13" fill="var(--bg)" className="cat-o-fill" />
    </svg>
  );
}

/** The wordmark: "paw", the cat as the "o", "tom". Set in the brand face, so it stays crisp at any size. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={["wordmark-logo", className].filter(Boolean).join(" ")} translate="no" aria-hidden>
      paw
      <span className="wordmark-o">
        <CatO />
      </span>
      tom
    </span>
  );
}
