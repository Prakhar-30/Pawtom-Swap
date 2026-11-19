// The collapse charge, as the hook computes it (MECHANISM.md §3), ported from model/pawtom_model.py.
// All quantities are plain floats: log-prices u = ln P, widths in log-price units (1 bp = 1e-4).

const SQRT_PI_2 = Math.sqrt(Math.PI / 2);
const P = 0.3275911;
const A = [0.254829592, -0.284496736, 1.421413741, -1.453152027, 1.061405429] as const;

/** Abramowitz & Stegun 7.1.26, the approximation the contract uses (absolute error < 1.5e-7). */
export function erf(x: number): number {
  if (x === 0) return 0;
  const s = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + P * ax);
  const poly = t * (A[0] + t * (A[1] + t * (A[2] + t * (A[3] + t * A[4]))));
  return s * (1 - poly * Math.exp(-ax * ax));
}

/** K(x) = 1 − exp(−x² / 2w²) beyond the dead zone: the share of a move that is charged at distance x past it. */
export function kernel(x: number, w: number): number {
  return x <= 0 ? 0 : 1 - Math.exp(-(x * x) / (2 * w * w));
}

/** ∫ₐᵇ K(x) dx in closed form. */
export function intK(a: number, b: number, w: number): number {
  const s = w * Math.SQRT2;
  return b - a - w * SQRT_PI_2 * (erf(b / s) - erf(a / s));
}

/** The kernel integral over the part of the path u0 → u1 that moves away from μ, beyond the dead zone z. */
export function awayInt(u0: number, u1: number, mu: number, w: number, z: number): number {
  const a = u0 - mu;
  const b = u1 - mu;
  if (b > a) {
    const lo = Math.max(a, z);
    return b > lo ? intK(lo - z, b - z, w) : 0;
  }
  const hi = Math.min(a, -z);
  return hi > b ? intK(-hi - z, -b - z, w) : 0;
}

/** Average kernel over the path: the charge as a fraction of the cap. 0 ≤ avgK ≤ 1. */
export function avgK(u0: number, u1: number, mu: number, w: number, z: number): number {
  const d = Math.abs(u1 - u0);
  return d > 0 ? Math.min(1, Math.max(0, awayInt(u0, u1, mu, w, z) / d)) : 0;
}

/** Charge rate (fraction of the unspecified amount) for a move u0 → u1. */
export function chargeRate(u0: number, u1: number, mu: number, w: number, z: number, cap: number): number {
  return cap * avgK(u0, u1, mu, w, z);
}

export const BPS = 1e-4;
export const toBps = (x: number) => x / BPS;
