import { useMemo } from "react";
import { blobField, contourLoops, contourPath, sampleField, type Blob } from "../lib/contours";

// Pawtom: a paw print drawn as the level sets of five Gaussians, the same kind of probability packet the hook
// computes. Never line art: every edge is a contour of a density.
const PAW: Blob[] = [
  { x: 0.5, y: 0.66, sx: 0.15, sy: 0.12 }, // pad
  { x: 0.5, y: 0.43, sx: 0.12, sy: 0.08, a: 0.35 }, // pad bridge
  { x: 0.27, y: 0.4, sx: 0.065, sy: 0.085, rot: -0.35 },
  { x: 0.4, y: 0.25, sx: 0.065, sy: 0.085, rot: -0.12 },
  { x: 0.6, y: 0.25, sx: 0.065, sy: 0.085, rot: 0.12 },
  { x: 0.73, y: 0.4, sx: 0.065, sy: 0.085, rot: 0.35 },
];

type Props = {
  size: number;
  /** Spread of the packet: 1 = rest; larger = more uncertain (the contours loosen). */
  spread?: number;
  title?: string;
  className?: string;
};

export function PawGlyph({ size, spread = 1, title, className }: Props) {
  const { fill, lines } = useMemo(() => {
    const n = size <= 32 ? 40 : 72;
    const field = sampleField(n, n, blobField(PAW, spread));
    // Size ladder: 16–20 px = one filled level set; up to 32 px = fill + one inner contour; 48 px+ = full contours.
    const fillLevel = 0.42;
    const levels = size <= 20 ? [] : size <= 32 ? [0.75] : [0.55, 0.7, 0.85, 1.0];
    return {
      fill: contourLoops(field, fillLevel, 100, 100),
      lines: levels.map((l) => contourPath(field, l, 100, 100)),
    };
  }, [size, spread]);
  const small = size <= 32;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      {small ? (
        <path d={fill} fill="currentColor" fillRule="evenodd" />
      ) : (
        <path d={fill} fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinejoin="round" />
      )}
      {lines.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke={small ? "var(--glyph-inner, var(--bg))" : "currentColor"}
          strokeWidth={small ? 5 : 1.6}
          strokeLinecap="round"
          opacity={small ? 1 : 0.55 + i * 0.12}
        />
      ))}
    </svg>
  );
}
