// The momentum charge (v7 and v8), as the hook computes it (MECHANISM.md), ported from model/pawtom_model.py.
// All quantities are plain floats: log-prices u = ln P, moves and widths in log-price units (1 bp = 1e-4).

/** K(x) = 1 - exp(-x^2 / 2w^2) for x > 0: how much of the cap a measured move beyond the dead zone earns. */
export function kernel(x: number, w: number): number {
  return x <= 0 ? 0 : 1 - Math.exp(-(x * x) / (2 * w * w));
}

/** The momentum charge rate (fraction of the unspecified amount) a swap continuing a measured move pays. */
export function momentumRate(delta: number, w: number, z: number, cap: number): number {
  return cap * kernel(Math.abs(delta) - z, w);
}

export const BPS = 1e-4;
export const toBps = (x: number) => x / BPS;
