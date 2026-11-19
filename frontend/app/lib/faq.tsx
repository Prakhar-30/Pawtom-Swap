import type { ReactNode } from "react";
import { Link } from "react-router";

/** One source for the FAQ, shown in full in the docs and in part on the landing page. */
export const FAQ: { q: string; a: ReactNode; landing?: boolean }[] = [
  { q: "Do I need a wallet to use the site?", a: "No. Every page reads the chain directly, and you can simulate any swap. A wallet is only needed to send one.", landing: true },
  { q: "Why did my small swap pay a charge?", a: "The charge depends on where the price is relative to μ, not on trade size. A small swap that starts beyond the dead zone and pushes further away pays.", landing: true },
  { q: "Why did my big swap pay nothing?", a: "It either stayed within the dead zone of μ, or it moved the price back toward μ. Moves toward the measured price are free." },
  { q: "When does μ change?", a: "At the first swap after the window has passed, and only while the pool has liquidity in range. There’s no timer: a quiet pool keeps its μ until someone swaps." },
  { q: "Where does the charge go?", a: "To the liquidity in range at that moment, in the same swap, through the PoolManager’s donate. If no liquidity is in range, the hook holds it and donates it at the next measurement.", landing: true },
  { q: "Can I avoid it by splitting my trade?", a: "No. The charge is an integral over the price path within a window, so one swap or twenty through the same prices pay the same total.", landing: true },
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
