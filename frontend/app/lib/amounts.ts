import type { PoolSnapshot } from "./chain";
import { BPS } from "./pawtom-math";

/** Raw input needed to move the pool price by `bps` (within the active range, before the LP fee is added back).
 *  Positive bps raise u = ln(token1/token0), which needs token1 in; negative bps need token0 in. */
export function inputForMove(p: PoolSnapshot, bps: number): { zeroForOne: boolean; amountIn: bigint } {
  const L = Number(p.liquidity);
  const sp0 = Math.exp(p.u / 2);
  const sp1 = Math.exp((p.u + bps * BPS) / 2);
  const zeroForOne = bps < 0;
  const net = zeroForOne ? L * (1 / sp1 - 1 / sp0) : L * (sp1 - sp0);
  const gross = net / (1 - p.fee);
  return { zeroForOne, amountIn: BigInt(Math.max(0, Math.round(gross))) };
}
