import { createElement } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useWriteContract } from "wagmi";
import { USDC, WETH, erc20Abi, unichainSepolia, type Token } from "./contracts";
import { runTx, useTxRun } from "./txRunner";

/**
 * Claim test tokens from their own faucet() (one transaction per token), in the same glass loader as a swap: a step
 * per token, the cat grooming while it runs, happy or "dead" at the end. Then every balance on the page refreshes.
 * Used where the need shows up: a swap or deposit you are short for, your portfolio, the command menu.
 */
export function useFaucet() {
  const { writeContractAsync } = useWriteContract();
  const qc = useQueryClient();
  const busy = useTxRun() !== null;
  const claim = async (tokens: Token[] = [USDC, WETH]) => {
    if (busy) return;
    const names = tokens.map((t) => t.symbol).join(" and ");
    return runTx({
      steps: tokens.map((t) => ({
        key: t.symbol,
        label: `Get test ${t.symbol}`,
        run: async () => {
          try {
            return await writeContractAsync({ address: t.address, abi: erc20Abi, functionName: "faucet", chainId: unichainSepolia.id });
          } catch (e) {
            const m = e instanceof Error ? e.message : "";
            if (/rejected|denied|insufficient funds/i.test(m)) throw e;
            throw new Error(`The ${t.symbol} faucet refused. This address may have claimed recently; try again later.`);
          }
        },
      })),
      success: createElement("p", { className: "tx-done-title" }, `Test ${names} added to your wallet`),
      doneToast: `Test ${names} added to your wallet`,
      // Balances change as soon as the claims land, while the loader still shows the result.
      onSuccess: () => void qc.invalidateQueries(),
    });
  };
  return { claim, busy };
}
