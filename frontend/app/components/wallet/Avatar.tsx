import { useMemo } from "react";
import { keccak256, type Address } from "viem";
import { MARK_EYE_L, MARK_EYE_R, MARK_HEAD, almond } from "../art/geometry";

// Your cat: a personal avatar derived from the wallet address, so the same wallet always gets the same cat and two
// wallets almost never match. Built from the logo's head mark with traits read off the address hash: background hue,
// fur, a patch, eye colour and eye shape (10 × 6 × 4 × 5 × 3 = 3,600 combinations). Deterministic, so nothing is
// stored; a chosen avatar can later live with the user's profile.

const BG = ["#d7f3fb", "#dfe9ff", "#e7e1ff", "#ffe1ef", "#ffe6d6", "#fff1c9", "#e2f6dc", "#d9f2ec", "#eceef2", "#ffdcdc"];
const FUR = ["#1b1f27", "#e08a3c", "#f2e5cc", "#8a93a3", "#5b4636", "#f7f8fa"];
const EYES = ["#3fcff2", "#f3b33d", "#62d59c", "#b48cf2", "#ff8fab"];

function traits(address: string) {
  const h = keccak256(address.toLowerCase() as Address);
  const byte = (i: number) => parseInt(h.slice(2 + i * 2, 4 + i * 2), 16);
  const fur = FUR[byte(1) % FUR.length];
  // A patch in a contrasting coat, on one ear, round one eye, or none.
  const patch = byte(2) % 4; // 0 none, 1 left ear, 2 right ear, 3 eye
  const patchFur = FUR[(byte(1) + 1 + (byte(5) % (FUR.length - 1))) % FUR.length];
  return { bg: BG[byte(0) % BG.length], fur, patch, patchFur, eye: EYES[byte(3) % EYES.length], shape: byte(4) % 3 };
}

const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150;
};

export function Avatar({ address, size = 36 }: { address: string; size?: number }) {
  const t = useMemo(() => traits(address), [address]);
  const id = useMemo(() => `av${address.slice(2, 10)}`, [address]);
  const line = light(t.fur) ? "#1b1f27" : "#f7f8fa"; // nose, pupils and inner ears contrast with the fur
  const eye = (c: readonly [number, number], tilt: number) =>
    t.shape === 2 ? (
      // sleepy: a closed, content curve
      <path d={`M${c[0] - 2.4} ${c[1]}C${c[0] - 1.2} ${c[1] + 1.6} ${c[0] + 1.2} ${c[1] + 1.6} ${c[0] + 2.4} ${c[1]}`} fill="none" stroke={line} strokeWidth={1.3} strokeLinecap="round" />
    ) : (
      <g>
        <path d={almond(c, t.shape === 0 ? 5.2 : 4.4, t.shape === 0 ? 4.2 : 4.4, tilt)} fill={t.eye} />
        <ellipse cx={c[0]} cy={c[1]} rx={0.7} ry={t.shape === 0 ? 1.7 : 1.2} fill="#10151c" />
      </g>
    );
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" className="avatar" aria-hidden>
      <defs>
        <clipPath id={`${id}c`}>
          <circle cx="18" cy="18" r="18" />
        </clipPath>
        <clipPath id={`${id}h`}>
          <path d={MARK_HEAD} transform="translate(2 5)" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        <rect width="36" height="36" fill={t.bg} />
        <g transform="translate(2 5)">
          <path d={MARK_HEAD} fill={t.fur} />
        </g>
        {/* patch, painted inside the head's outline */}
        <g clipPath={`url(#${id}h)`}>
          {t.patch === 1 ? <rect x="2" y="5" width="12" height="11" fill={t.patchFur} /> : null}
          {t.patch === 2 ? <rect x="22" y="5" width="12" height="11" fill={t.patchFur} /> : null}
          {t.patch === 3 ? <circle cx={MARK_EYE_R[0] + 2} cy={MARK_EYE_R[1] + 5} r="5.6" fill={t.patchFur} /> : null}
        </g>
        <g transform="translate(2 5)">
          {eye(MARK_EYE_L, 0.5)}
          {eye(MARK_EYE_R, -0.5)}
          <path d="M15 21.6h2l-1 1.2z" fill={line} opacity={0.8} />
        </g>
      </g>
    </svg>
  );
}
