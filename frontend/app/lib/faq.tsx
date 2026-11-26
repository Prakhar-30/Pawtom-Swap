import type { ReactNode } from "react";
import { Link } from "react-router";

/** One source for the FAQ, shown in full in the docs and in part on the landing page. */
export const FAQ: { q: string; a: ReactNode; landing?: boolean }[] = [
  { q: "Do I need a wallet to use the site?", a: "No. Every page reads the chain directly, and you can simulate any swap. A wallet is only needed to send one.", landing: true },
  { q: "Why did my small swap pay a charge?", a: "The charge depends on the last block’s move and your direction, not on your size. A small swap that keeps pushing the price the way the last block moved it pays up to 2 bps.", landing: true },
  { q: "Why did my big swap pay nothing?", a: "It went against the last block’s move, or the last move was inside the 0.5 bps dead zone, or it was more than a minute old. Any of those pays only the LP fee." },
  { q: "When does the measurement change?", a: "At the first swap of every block, and only while the pool has liquidity in range. A measurement counts for 60 seconds; a quiet pool goes back to the LP fee alone." },
  { q: "What is the priority charge?", a: "A transaction that bids a priority fee above 0.1 gwei, to be ordered first in a block, pays a charge on that bid, at most 0.1% of the swap. Contested arbitrage bids this way; the app always bids below it, so you never pay it here." },
  { q: "Where does the charge go?", a: "To the liquidity in range at that moment, in the same swap, through the PoolManager’s donate. If no liquidity is in range, the hook holds it and donates it at the next measurement.", landing: true },
  { q: "Can I avoid it by splitting my trade?", a: "Not inside a block: every swap in it faces the same measurement and pays the same rate. Across blocks, each step of a walked move continues the previous one and pays. Slicing patiently, a minute apart or inside the dead zone, pays only the LP fee.", landing: true },
  {
    q: "Is this audited?",
    a: (
      <>
        Internally, with 16 findings: 9 fixed, 7 acknowledged. See the <Link viewTransition to="/docs/audit">internal review</Link>. There’s no external audit yet.
      </>
    ),
    landing: true,
  },
  { q: "Are these real tokens?", a: "No. Everything runs on the Unichain Sepolia testnet with test USDC and test WETH that have no value.", landing: true },
];

export const faqId = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "");
