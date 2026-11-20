import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { maxUint256, parseEventLogs } from "viem";
import { useAccount, useBalance, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { ADDR, MAIN_POOL, erc20Abi, poolManagerAbi, routerAbi, unichainSepolia } from "../../lib/contracts";
import { publicClient, readPool } from "../../lib/chain";
import { formatAmount, getQuote, rateBps, type Quote } from "../../lib/quote";
import { ReviewRow, TxSheet, type TxStep } from "../tx/TxSheet";
import { useConnect } from "../wallet/Providers";
import { useFaucet } from "../../lib/useFaucet";

type Props = { quote: Quote | undefined; slippage: number; onSimulate: () => void; onSwapped: () => void; loading: boolean };

const MIN_GAS = 20_000_000_000_000n; // 0.00002 ETH covers a swap on Unichain Sepolia with room to spare

/** The primary action names the blocker and performs it; a clear path opens the review sheet. */
export function SwapButton({ quote, slippage, onSimulate, onSwapped, loading }: Props) {
  const { address, isConnected, chainId } = useAccount();
  const { connect } = useConnect();
  const { switchChain } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const qc = useQueryClient();
  const faucet = useFaucet();
  const [open, setOpen] = useState(false);
  const [unlimited, setUnlimited] = useState(false);
  const [paid, setPaid] = useState<string | null>(null);
  const [frozen, setFrozen] = useState<Quote | null>(null); // the quote the user reviewed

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

  const block = (() => {
    if (!quote || !tokenIn) return { label: loading ? "Getting a quote…" : "Enter an amount", act: undefined };
    if (!isConnected) return { label: "Connect to swap", act: () => connect() };
    if (chainId !== unichainSepolia.id) return { label: "Switch to Unichain Sepolia", act: () => switchChain({ chainId: unichainSepolia.id }) };
    if (eth.data && eth.data.value < MIN_GAS)
      return { label: "Get test ETH for gas", act: () => window.open("https://docs.unichain.org/docs/tools/faucets", "_blank", "noreferrer") };
    // Short of the token: the fix is one click away, so the button is the fix (test tokens come from their own faucet).
    if (bal.data !== undefined && bal.data < quote.amountIn)
      return { label: faucet.busy ? `Getting test ${tokenIn.symbol}…` : `Get test ${tokenIn.symbol}`, act: faucet.busy ? undefined : () => faucet.claim([tokenIn]).then(() => bal.refetch()) };
    const high = quote.impact >= 0.03 || quote.rate + quote.impact >= 0.01;
    return {
      label: high ? "Review high-cost swap" : "Review swap",
      act: () => {
        setFrozen(quote);
        setPaid(null);
        setOpen(true);
      },
    };
  })();

  const q = frozen ?? quote;
  const zeroForOne = q ? q.tokenIn.address.toLowerCase() === MAIN_POOL.key.currency0.toLowerCase() : false;
  const minOut = q ? (q.amountOut * BigInt(Math.round((1 - slippage) * 1e6))) / 1_000_000n : 0n;
  const maxIn = q ? (q.amountIn * BigInt(Math.round((1 + slippage) * 1e6))) / 1_000_000n : 0n;
  const chargeTok = q ? (q.exactIn ? q.tokenOut : q.tokenIn) : undefined;

  const steps: TxStep[] = q
    ? [
        {
          key: "approve",
          label: `Allow the router to use ${unlimited ? "your" : formatAmount(q.exactIn ? q.amountIn : maxIn, q.tokenIn.decimals)} ${q.tokenIn.symbol}`,
          skip: allowance.data !== undefined && allowance.data >= (q.exactIn ? q.amountIn : maxIn),
          run: () =>
            writeContractAsync({
              address: q.tokenIn.address,
              abi: erc20Abi,
              functionName: "approve",
              args: [ADDR.router, unlimited ? maxUint256 : q.exactIn ? q.amountIn : maxIn],
              chainId: unichainSepolia.id,
            }),
        },
        {
          key: "swap",
          label: `Swap ${q.tokenIn.symbol} for ${q.tokenOut.symbol}`,
          run: async () => {
            // Re-quote at submit: if the window re-measured since the review, the charge may differ.
            const fresh = await getQuote(q, await readPool(), Math.floor(Date.now() / 1000));
            if (q.exactIn && fresh.amountOut < minOut)
              throw new Error(`The price moved: you would now receive ${formatAmount(fresh.amountOut, q.tokenOut.decimals)} ${q.tokenOut.symbol}, below your minimum. Close and re-quote.`);
            if (!q.exactIn && fresh.amountIn > maxIn)
              throw new Error(`The price moved: you would now pay ${formatAmount(fresh.amountIn, q.tokenIn.decimals)} ${q.tokenIn.symbol}, above your maximum. Close and re-quote.`);
            const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
            const hash = await writeContractAsync({
              address: ADDR.router,
              abi: routerAbi,
              functionName: q.exactIn ? "swapExactTokensForTokens" : "swapTokensForExactTokens",
              args: q.exactIn
                ? [q.amountIn, minOut, zeroForOne, MAIN_POOL.key, "0x", address!, deadline]
                : [q.amountOut, maxIn, zeroForOne, MAIN_POOL.key, "0x", address!, deadline],
              chainId: unichainSepolia.id,
              gas: 3_000_000n,
            });
            // Read the charge actually paid from the receipt: the PoolManager's Donate sent by the hook.
            publicClient.waitForTransactionReceipt({ hash }).then((rc) => {
              const ev = parseEventLogs({ abi: poolManagerAbi, logs: rc.logs, eventName: "Donate" }).find(
                (l) => (l.args as { sender: string }).sender.toLowerCase() === ADDR.hook.toLowerCase(),
              );
              if (!ev) setPaid("No charge: the swap stayed within the dead zone.");
              else {
                const a = ev.args as { amount0: bigint; amount1: bigint };
                const parts = [a.amount0 > 0n ? `${formatAmount(a.amount0, 6, 4)} USDC` : "", a.amount1 > 0n ? `${formatAmount(a.amount1, 18, 6)} WETH` : ""].filter(Boolean);
                setPaid(`${parts.join(" and ")} paid to in-range LPs in this swap.`);
              }
            });
            return hash;
          },
        },
      ]
    : [];

  return (
    <div className="swap-actions">
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={!block.act}
        onClick={block.act}
      >
        {block.label}
      </button>
      <button type="button" className="text-link as-button sim-link" disabled={!quote} onClick={onSimulate}>
        Simulate instead, nothing is sent
      </button>

      {q && chargeTok ? (
        <TxSheet
          open={open}
          onOpenChange={setOpen}
          title="Review swap"
          confirmLabel="Confirm swap"
          doneToast={`Swapped ${formatAmount(q.amountIn, q.tokenIn.decimals)} ${q.tokenIn.symbol} for ${formatAmount(q.amountOut, q.tokenOut.decimals)} ${q.tokenOut.symbol}`}
          steps={steps}
          onDone={() => {
            qc.invalidateQueries({ queryKey: ["pool"] });
            qc.invalidateQueries({ queryKey: ["swaps"] });
            bal.refetch();
            eth.refetch();
            allowance.refetch();
            onSwapped();
          }}
          warning={
            q.remeasures
              ? "The window is due: your swap re-measures the price first, so the charge is re-quoted when you confirm. If it moved past your slippage, nothing is sent."
              : undefined
          }
          review={
            <>
              <div className="review-big">
                <span className="rb-label">You pay</span>
                <span className="rb-value num">
                  {formatAmount(q.amountIn, q.tokenIn.decimals)} {q.tokenIn.symbol}
                </span>
              </div>
              <div className="review-big">
                <span className="rb-label">You receive</span>
                <span className="rb-value num">
                  {formatAmount(q.amountOut, q.tokenOut.decimals)} {q.tokenOut.symbol}
                </span>
              </div>
              <ReviewRow
                label="Pawtom charge"
                value={q.rate > 0 ? `${formatAmount(q.charge, chargeTok.decimals)}\u00a0${chargeTok.symbol} to LPs (${rateBps(q.rate).toFixed(1)}\u00a0bps)` : "None, inside the dead zone"}
                strong={q.rate > 0}
              />
              <ReviewRow label="LP fee" value="4.5 bps" />
              <ReviewRow label="Price impact" value={`${(q.impact * 100).toFixed(2)}%`} />
              <ReviewRow
                label={q.exactIn ? "Minimum received" : "Maximum paid"}
                value={q.exactIn ? `${formatAmount(minOut, q.tokenOut.decimals)} ${q.tokenOut.symbol}` : `${formatAmount(maxIn, q.tokenIn.decimals)} ${q.tokenIn.symbol}`}
              />
              <ReviewRow label="Max slippage" value={`${(slippage * 100).toFixed(2)}%`} />
              <ReviewRow label="Network cost" value="under 0.0001 ETH" />
              {allowance.data !== undefined && allowance.data < (q.exactIn ? q.amountIn : maxIn) ? (
                <label className="approve-toggle">
                  <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} /> Allow unlimited {q.tokenIn.symbol} for
                  future swaps
                </label>
              ) : null}
            </>
          }
          success={
            <>
              <p className="tx-done-title">Swapped</p>
              <p className="tx-done-sub num">
                {formatAmount(q.amountIn, q.tokenIn.decimals)} {q.tokenIn.symbol} for about {formatAmount(q.amountOut, q.tokenOut.decimals)} {q.tokenOut.symbol}.
              </p>
              <p className="tx-done-sub">{paid ?? "Reading the charge from the receipt…"}</p>
            </>
          }
        />
      ) : null}
    </div>
  );
}
