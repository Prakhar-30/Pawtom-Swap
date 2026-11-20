// Token symbols, drawn as their real marks: USDC's coin (the "$" between two arcs), the Ether diamond on Ethereum's
// indigo, and WETH as the same diamond inside a dashed ring (wrapped). Hand-authored SVG, so they stay crisp at any
// size and need no network. Decorative: the symbol's name is always written next to it.

type Props = { symbol: string; size?: number; className?: string };

function Diamond() {
  // The Ether diamond: an upper and a lower facet pair, light faces on the left.
  return (
    <g transform="translate(16 16)">
      <path d="M0 -10.5L-6.4 0.4L0 4.2Z" fill="#ffffff" fillOpacity={0.62} />
      <path d="M0 -10.5L6.4 0.4L0 4.2Z" fill="#ffffff" />
      <path d="M0 5.6L-6.4 1.8L0 10.5Z" fill="#ffffff" fillOpacity={0.62} />
      <path d="M0 5.6L6.4 1.8L0 10.5Z" fill="#ffffff" />
    </g>
  );
}

export function TokenIcon({ symbol, size = 24, className }: Props) {
  const s = symbol.toUpperCase();
  const common = { width: size, height: size, viewBox: "0 0 32 32", className: ["token-icon", className].filter(Boolean).join(" "), "aria-hidden": true as const };
  if (s === "USDC")
    return (
      <svg {...common}>
        <circle cx="16" cy="16" r="16" fill="var(--token-usdc)" />
        {/* the two side arcs */}
        <path d="M12.6 7.3A9.6 9.6 0 0 0 12.6 24.7" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M19.4 7.3A9.6 9.6 0 0 1 19.4 24.7" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        {/* the dollar sign */}
        <path
          d="M18.6 13.4c0-1.6-1.2-2.3-2.6-2.3s-2.6.7-2.6 2.1c0 3.2 5.4 1.6 5.4 5 0 1.5-1.3 2.4-2.8 2.4-1.6 0-2.8-.8-2.9-2.4"
          fill="none"
          stroke="#fff"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path d="M16 9.2v2M16 20.6v2.2" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  if (s === "WETH")
    return (
      <svg {...common}>
        <circle cx="16" cy="16" r="16" fill="var(--token-eth)" />
        <circle cx="16" cy="16" r="13.2" fill="none" stroke="#fff" strokeOpacity={0.7} strokeWidth="1.1" strokeDasharray="2.2 2" />
        <g transform="translate(16 16) scale(0.86) translate(-16 -16)">
          <Diamond />
        </g>
      </svg>
    );
  if (s === "ETH")
    return (
      <svg {...common}>
        <circle cx="16" cy="16" r="16" fill="var(--token-eth)" />
        <Diamond />
      </svg>
    );
  return (
    <svg {...common}>
      <circle cx="16" cy="16" r="16" fill="var(--muted)" />
      <text x="16" y="20.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">
        {s[0]}
      </text>
    </svg>
  );
}

/** Two overlapping marks for a pair (USDC / WETH). */
export function PairIcon({ a, b, size = 28 }: { a: string; b: string; size?: number }) {
  return (
    <span className="pair-icon" aria-hidden>
      <TokenIcon symbol={a} size={size} />
      <TokenIcon symbol={b} size={size} />
    </span>
  );
}
