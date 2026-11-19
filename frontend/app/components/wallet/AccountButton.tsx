import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { formatUnits } from "viem";
import { useAccount, useBalance, useDisconnect, useReadContracts, useSwitchChain, useWriteContract } from "wagmi";
import { ADDR, EXPLORER, USDC, WETH, erc20Abi, unichainSepolia } from "../../lib/contracts";
import { publicClient } from "../../lib/chain";
import { useConnect } from "./Providers";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const fmt = (v: bigint | undefined, d: number, max = 4) =>
  v === undefined ? "…" : Number(formatUnits(v, d)).toLocaleString("en-US", { maximumFractionDigits: max });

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
  const { writeContractAsync } = useWriteContract();
  const bal = useBalances();
  const [busy, setBusy] = useState(false);

  if (!isConnected || !address)
    return (
      <button type="button" className="btn btn-primary btn-sm" onClick={() => connect()}>
        Connect
      </button>
    );

  const getTokens = async () => {
    setBusy(true);
    const id = toast.loading("Claiming test USDC and WETH");
    try {
      for (const t of [USDC, WETH]) {
        const hash = await writeContractAsync({ address: t.address, abi: erc20Abi, functionName: "faucet", chainId: unichainSepolia.id });
        await publicClient.waitForTransactionReceipt({ hash });
      }
      await bal.refetch();
      toast.success("Test USDC and WETH added", { id });
    } catch (e) {
      const msg = e instanceof Error ? e.message.split("\n")[0] : "";
      toast.error(/rejected|denied/i.test(msg) ? "You cancelled it in your wallet." : "The faucet refused: this address may have claimed already.", { id });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="btn btn-sm account-btn">
          <span className="account-dot" aria-hidden />
          <span className="tnum">{short(address)}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover account-pop" align="end" sideOffset={8} collisionPadding={12}>
          <div className="acct-head">
            <span className="acct-addr mono">{short(address)}</span>
            <button
              type="button"
              className="copy"
              onClick={() => {
                navigator.clipboard?.writeText(address);
                toast("Address copied");
              }}
            >
              Copy
            </button>
          </div>
          <p className="acct-sub">{connector?.name ?? "Wallet"} on Unichain Sepolia</p>
          <dl className="acct-bal">
            <div>
              <dt>ETH</dt>
              <dd className="tnum">{fmt(bal.eth, 18, 5)}</dd>
            </div>
            <div>
              <dt>USDC</dt>
              <dd className="tnum">{fmt(bal.usdc, 6, 2)}</dd>
            </div>
            <div>
              <dt>WETH</dt>
              <dd className="tnum">{fmt(bal.weth, 18, 5)}</dd>
            </div>
          </dl>
          <button type="button" className="btn btn-sm acct-wide" disabled={busy} onClick={getTokens}>
            {busy ? "Claiming" : "Get test USDC and WETH"}
          </button>
          <nav className="acct-links" aria-label="Account">
            <Popover.Close asChild>
              <Link to={`/portfolio/${address}`}>Portfolio</Link>
            </Popover.Close>
            <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">
              View on explorer
            </a>
            <a href={`${EXPLORER}/address/${ADDR.hook}`} target="_blank" rel="noreferrer">
              Pawtom hook contract
            </a>
            <a href="https://docs.unichain.org/docs/tools/faucets" target="_blank" rel="noreferrer">
              Test ETH faucets
            </a>
          </nav>
          <button type="button" className="text-link as-button acct-disconnect" onClick={() => disconnect()}>
            Disconnect
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
