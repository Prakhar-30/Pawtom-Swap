import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import { Link } from "react-router";
import { useAccount, useBalance, useDisconnect, useReadContracts, useSwitchChain } from "wagmi";
import { EXPLORER, USDC, WETH, erc20Abi, unichainSepolia, type Token } from "../../lib/contracts";
import { formatBalance } from "../../lib/quote";
import { useConnect } from "./Providers";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function useBalances() {
  const { address } = useAccount();
  const eth = useBalance({ address, chainId: unichainSepolia.id, query: { enabled: !!address, refetchInterval: 15_000 } });
  const tokens = useReadContracts({
    contracts: [USDC, WETH].map((t) => ({
      address: t.address,
      abi: erc20Abi,
      functionName: "balanceOf" as const,
      args: [address!],
      chainId: unichainSepolia.id,
    })),
    query: { enabled: !!address, refetchInterval: 15_000 },
  });
  return {
    eth: eth.data?.value,
    usdc: tokens.data?.[0]?.result as bigint | undefined,
    weth: tokens.data?.[1]?.result as bigint | undefined,
    refetch: () => Promise.all([eth.refetch(), tokens.refetch()]),
  };
}

/** Wrong network: one bar under the top bar, with the fix in it. */
export function ChainBar() {
  const { isConnected, chainId } = useAccount();
  const { switchChain, isPending } = useSwitchChain();
  if (!isConnected || chainId === unichainSepolia.id) return null;
  return (
    <div className="chain-bar" role="status">
      <span>Your wallet is on another network. Pawtom runs on Unichain Sepolia.</span>
      <button type="button" className="btn btn-primary btn-sm" disabled={isPending} onClick={() => switchChain({ chainId: unichainSepolia.id })}>
        {isPending ? "Switching" : "Switch to Unichain Sepolia"}
      </button>
    </div>
  );
}

export function AccountButton() {
  const { address, isConnected, connector } = useAccount();
  const { connect } = useConnect();
  const { disconnect } = useDisconnect();
  const bal = useBalances();
  const [copied, setCopied] = useState(false);

  if (!isConnected || !address)
    return (
      <button type="button" className="btn btn-primary btn-sm" onClick={() => connect()}>
        Connect
      </button>
    );

  // The account menu is about the account: who you are, what you hold, where to see more, and leaving.
  const rows: [Token | "ETH", bigint | undefined][] = [
    ["ETH", bal.eth],
    [USDC, bal.usdc],
    [WETH, bal.weth],
  ];
  return (
    <Popover.Root onOpenChange={() => setCopied(false)}>
      <Popover.Trigger asChild>
        <button type="button" className="btn btn-sm account-btn" aria-label={`Account ${short(address)}`}>
          <span className="account-dot" aria-hidden />
          <span className="mono">{short(address)}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="account-pop" align="end" sideOffset={8} collisionPadding={12}>
          <div className="acct-head">
            <div className="acct-id">
              <span className="acct-addr mono" translate="no">
                {short(address)}
              </span>
              <span className="acct-sub">
                <span className="account-dot" aria-hidden /> {connector?.name ?? "Wallet"} on Unichain Sepolia
              </span>
            </div>
            <button
              type="button"
              className="acct-copy"
              data-done={copied || undefined}
              onClick={() => {
                navigator.clipboard?.writeText(address);
                setCopied(true);
              }}
            >
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <dl className="acct-bal" aria-label="Balances">
            {rows.map(([t, v]) => {
              const sym = t === "ETH" ? "ETH" : t.symbol;
              return (
                <div key={sym}>
                  <dt>
                    <span className={`token-mark token-${sym.toLowerCase()}`} aria-hidden>
                      {sym[0]}
                    </span>
                    {sym}
                  </dt>
                  <dd className="num">{v === undefined ? <span className="skeleton" /> : formatBalance(v, t === "ETH" ? 18 : t.decimals)}</dd>
                </div>
              );
            })}
          </dl>
          <nav className="acct-links" aria-label="Account">
            <Popover.Close asChild>
              <Link viewTransition to={`/portfolio/${address}`}>Your portfolio</Link>
            </Popover.Close>
            <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">
              View on the explorer
            </a>
          </nav>
          <button type="button" className="acct-disconnect" onClick={() => disconnect()}>
            Disconnect
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
