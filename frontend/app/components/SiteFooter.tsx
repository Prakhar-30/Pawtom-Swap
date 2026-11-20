import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { publicClient } from "../lib/chain";
import { ADDR, EXPLORER, USDC, WETH } from "../lib/contracts";
import { Wordmark } from "./art/Logo";

// One footer for the whole site: the landing, the app and the docs.
//   - a short line on what Pawtom is, and the network's live status (the latest block, linked to the explorer)
//   - link columns grouped as on DeFi apps: the app itself, learning, building, the source
//   - the wordmark set very large across the bottom, with the cat as the "o"
//   - the testnet notice and a way back to the top

const COLS: { title: string; links: { label: string; to?: string; href?: string }[] }[] = [
  {
    title: "App",
    links: [
      { label: "Swap", to: "/swap" },
      { label: "Pool", to: "/pool" },
      { label: "Portfolio", to: "/portfolio" },
      { label: "Analytics", to: "/analytics" },
    ],
  },
  {
    title: "Learn",
    links: [
      { label: "Docs", to: "/docs" },
      { label: "The mechanism", to: "/docs/mechanism" },
      { label: "Trading strategies", to: "/docs/strategies" },
      { label: "FAQ", to: "/docs/faq" },
    ],
  },
  {
    title: "Build",
    links: [
      { label: "Integrating", to: "/docs/integrating" },
      { label: "Contracts", to: "/docs/contracts" },
      { label: "Deployments", to: "/docs/deployments" },
      { label: "Audit notes", to: "/docs/audit" },
    ],
  },
  {
    title: "Source",
    links: [
      { label: "GitHub", href: "https://github.com/Prakhar-30/Pawtom-Swap" },
      { label: "Hook on Blockscout", href: `${EXPLORER}/address/${ADDR.hook}` },
      { label: "Pool manager", href: `${EXPLORER}/address/${ADDR.poolManager}` },
      { label: "Test USDC token", href: `${EXPLORER}/token/${USDC.address}` },
      { label: "Test WETH token", href: `${EXPLORER}/token/${WETH.address}` },
    ],
  },
];

/** The network, live: the latest block, read every 12 s and linked to the explorer. */
function NetworkStatus() {
  const { data: block, isError } = useQuery({
    queryKey: ["footer", "block"],
    queryFn: () => publicClient.getBlockNumber(),
    refetchInterval: 12_000,
    staleTime: 10_000,
  });
  if (isError || block === undefined) return <p className="sf-status">Runs on Unichain Sepolia.</p>;
  return (
    <p className="sf-status" data-live>
      <i aria-hidden />
      Unichain Sepolia is live at block{" "}
      <a href={`${EXPLORER}/block/${block.toString()}`} target="_blank" rel="noreferrer" className="num">
        {block.toLocaleString("en-US")}
      </a>
    </p>
  );
}

export function SiteFooter({ withTabBar = false }: { withTabBar?: boolean }) {
  return (
    <footer className="site-footer" data-tabbar={withTabBar || undefined}>
      <div className="sf-inner">
        <div className="sf-top">
          <div className="sf-about">
            <p className="sf-line">A Uniswap v4 hook that charges a swap for the information it takes, and pays it to the pool’s LPs.</p>
            <NetworkStatus />
          </div>
          <nav className="sf-cols" aria-label="Footer">
            {COLS.map((c) => (
              <div key={c.title} className="sf-col">
                <h2>{c.title}</h2>
                <ul>
                  {c.links.map((l) => (
                    <li key={l.label}>
                      {l.to ? (
                        <Link to={l.to} viewTransition>
                          {l.label}
                        </Link>
                      ) : (
                        <a href={l.href} target="_blank" rel="noreferrer">
                          {l.label}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <Link to="/" className="sf-mark" aria-label="Pawtom home" viewTransition>
          <Wordmark />
        </Link>
        <div className="sf-bottom">
          <p>Testnet only: the tokens here have no value.</p>
          <a href="#main" className="sf-top-link">
            Back to top
          </a>
        </div>
      </div>
    </footer>
  );
}
