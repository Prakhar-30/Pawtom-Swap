import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { maxUint256 } from "viem";
import { useAccount, useBalance, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { ADDR, EXPLORER, MAIN_POOL, erc20Abi, routerAbi, unichainSepolia } from "../../lib/contracts";
import { publicClient } from "../../lib/chain";
import { formatAmount, getQuote, type Quote } from "../../lib/quote";
import { readPool } from "../../lib/chain";
import { useConnectSheet } from "../wallet/Providers";

type Props = { quote: Quote | undefined; slippage: number; onSimulate: () => void; onSwapped: () => void };

const MIN_GAS = 20_000_000_000_000n; // 0.00002 ETH covers a swap on Unichain Sepolia with room to spare

/** The primary button names the blocker, and performs it. One in-flight transaction per idempotency key. */
export function SwapButton({ quote, slippage, onSimulate, onSwapped }: Props) {
  const { address, isConnected, chainId } = useAccount();
  const { open } = useConnectSheet();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [unlimited, setUnlimited] = useState(false);
  const inflight = useRef<string | null>(null);

  const tokenIn = quote?.tokenIn;
  const eth = useBalance({ address, chainId: unichainSepolia.id, query: { enabled: !!address } });
  const bal = useReadContract({
    address: tokenIn?.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: unichainSepolia.id,
    query: { enabled: !!address && !!tokenIn },
  });
  const allowance = useReadContract({
    address: tokenIn?.address,
    abi: erc20Abi,
    functionName: "allowance",
    args: address ? [address, ADDR.router] : undefined,
    chainId: unichainSepolia.id,
    query: { enabled: !!address && !!tokenIn },
  });

  const run = async (key: string, label: string, fn: () => Promise<`0x${string}` | void>) => {
    if (inflight.current === key) return; // idempotency: a double click on the same action is a no-op
    inflight.current = key;
    setBusy(label);
    try {
      const hash = await fn();
      if (hash) {
        const id = toast.loading(`${label}: waiting for the block`);
        const rc = await publicClient.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("The transaction reverted.");
        toast.success(`${label}: done`, {
          id,
          action: { label: "View", onClick: () => window.open(`${EXPLORER}/tx/${hash}`, "_blank") },
        });
      }
      await Promise.all([eth.refetch(), bal.refetch(), allowance.refetch()]);
      qc.invalidateQueries({ queryKey: ["pool"] });
      qc.invalidateQueries({ queryKey: ["swaps"] });
    } catch (e) {
      const msg = e instanceof Error ? e.message.split("\n")[0] : "Something went wrong";
      toast.error(/rejected|denied/i.test(msg) ? "You cancelled it in your wallet." : msg);
    } finally {
      inflight.current = null;
      setBusy(null);
    }
  };

  const block = (() => {
    if (!quote || !tokenIn) return { label: "Enter an amount", act: undefined as undefined | (() => void) };
    if (!isConnected) return { label: "Connect to swap", act: () => open() };
    if (chainId !== unichainSepolia.id)
      return { label: "Switch to Unichain Sepolia", act: () => run("switch", "Switch network", async () => void (await switchChainAsync({ chainId: unichainSepolia.id }))) };
    if (eth.data && eth.data.value < MIN_GAS)
      return { label: "Get test ETH for gas", act: () => window.open("https://docs.unichain.org/docs/tools/faucets", "_blank") };
    if (bal.data !== undefined && bal.data < quote.amountIn)
      return {
        label: `Get test ${tokenIn.symbol}`,
        act: () =>
          run(`faucet-${tokenIn.symbol}`, `Test ${tokenIn.symbol}`, () =>
            writeContractAsync({ address: tokenIn.address, abi: erc20Abi, functionName: "faucet", chainId: unichainSepolia.id }),
          ),
      };
    if (allowance.data !== undefined && allowance.data < quote.amountIn)
      return {
        label: `Allow ${tokenIn.symbol} (step 1 of 2)`,
        act: () =>
          run(`approve-${tokenIn.symbol}`, `Allow ${tokenIn.symbol}`, () =>
            writeContractAsync({
              address: tokenIn.address,
              abi: erc20Abi,
              functionName: "approve",
              args: [ADDR.router, unlimited ? maxUint256 : quote.amountIn],
              chainId: unichainSepolia.id,
            }),
          ),
        approve: true,
      };
    const high = quote.impact >= 0.03 || quote.rate + quote.impact >= 0.01;
    return {
      label: high ? "Review high-cost swap" : "Swap",
      act: () =>
        run(`swap-${quote.block}-${quote.amountIn}-${quote.exactIn}`, "Swap", async () => {
          if (high && !window.confirm(`This swap costs ${(quote.rate * 1e4).toFixed(1)} bps in charge plus ${(quote.impact * 100).toFixed(2)}% price impact. Continue?`)) return;
          // Re-quote at submit: if the window re-measured since, the charge may differ.
          const fresh = await getQuote(quote, await readPool(), Math.floor(Date.now() / 1000));
          const zeroForOne = quote.tokenIn.address.toLowerCase() === MAIN_POOL.key.currency0.toLowerCase();
          const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
          if (quote.exactIn) {
            const minOut = (quote.amountOut * BigInt(Math.round((1 - slippage) * 1e6))) / 1_000_000n;
            if (fresh.amountOut < minOut) throw new Error(`The price moved: you would now receive ${formatAmount(fresh.amountOut, quote.tokenOut.decimals)} ${quote.tokenOut.symbol}, below your minimum. Review and try again.`);
            return writeContractAsync({
              address: ADDR.router,
              abi: routerAbi,
              functionName: "swapExactTokensForTokens",
              args: [quote.amountIn, minOut, zeroForOne, MAIN_POOL.key, "0x", address!, deadline],
              chainId: unichainSepolia.id,
              gas: 3_000_000n,
            });
          }
          const maxIn = (quote.amountIn * BigInt(Math.round((1 + slippage) * 1e6))) / 1_000_000n;
          if (fresh.amountIn > maxIn) throw new Error(`The price moved: you would now pay ${formatAmount(fresh.amountIn, quote.tokenIn.decimals)} ${quote.tokenIn.symbol}, above your maximum. Review and try again.`);
          return writeContractAsync({
            address: ADDR.router,
            abi: routerAbi,
            functionName: "swapTokensForExactTokens",
            args: [quote.amountOut, maxIn, zeroForOne, MAIN_POOL.key, "0x", address!, deadline],
            chainId: unichainSepolia.id,
            gas: 3_000_000n,
          });
        }).then(onSwapped),
    };
  })();

  return (
    <div className="swap-actions">
      <button type="button" className="btn btn-primary btn-block" disabled={!block.act || !!busy} onClick={block.act}>
        {busy ? `${busy}…` : block.label}
      </button>
      {"approve" in block && block.approve ? (
        <label className="approve-toggle">
          <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} /> Allow unlimited{" "}
          {tokenIn?.symbol} for future swaps
        </label>
      ) : null}
      <button type="button" className="btn btn-block-secondary" disabled={!quote} onClick={onSimulate}>
        Simulate this swap
      </button>
    </div>
  );
}
