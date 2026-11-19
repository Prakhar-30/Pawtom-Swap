import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useWriteContract } from "wagmi";
import { publicClient } from "./chain";
import { catMood } from "./companion";
import { USDC, WETH, erc20Abi, unichainSepolia, type Token } from "./contracts";

/**
 * Claim test tokens from their own faucet() (one transaction per token), then refresh every balance on the page.
 * Used where the need shows up: a swap or deposit you are short for, your portfolio, the command menu.
 */
export function useFaucet() {
  const { writeContractAsync } = useWriteContract();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const claim = async (tokens: Token[] = [USDC, WETH]) => {
    if (busy) return;
    setBusy(true);
    const names = tokens.map((t) => t.symbol).join(" and ");
    const id = toast.loading(`Getting test ${names}…`);
    try {
      for (const t of tokens) {
        const hash = await writeContractAsync({ address: t.address, abi: erc20Abi, functionName: "faucet", chainId: unichainSepolia.id });
        await publicClient.waitForTransactionReceipt({ hash });
      }
      await qc.invalidateQueries();
      toast.success(`Test ${names} added to your wallet`, { id });
      catMood("happy");
    } catch (e) {
      catMood("error");
      const msg = e instanceof Error ? e.message.split("\n")[0] : "";
      toast.error(
        /rejected|denied/i.test(msg) ? "You cancelled it in your wallet. Nothing was sent." : "The faucet refused. This address may have claimed recently; try again later.",
        { id },
      );
    } finally {
      setBusy(false);
    }
  };
  return { claim, busy };
}
