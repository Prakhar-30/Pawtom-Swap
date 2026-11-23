import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { maxUint256, parseEventLogs, parseAbi } from "viem";
import { useAccount, useSendTransaction, useSwitchChain, useWriteContract } from "wagmi";
import { MAIN_POOL, USDC, WETH, erc20Abi, unichainSepolia, type Token } from "../../lib/contracts";
import { displayPrice, publicClient, type PoolSnapshot } from "../../lib/chain";
import {
  PERMIT2,
  POSITION_MANAGER,
  amountsForLiquidity,
  increaseCalldata,
  liquidityForAmounts,
  mintCalldata,
  pairedAmount,
  permit2Abi,
  sqrtFromX96,
} from "../../lib/liquidity";
import { priceRangeForTicks, useLpApprovals } from "../../lib/pool";
import { useFaucet } from "../../lib/useFaucet";
import { formatAmount, formatBalance, parseAmount } from "../../lib/quote";
import { noteOwnWrite } from "../../lib/supabase";
import { ReviewRow, TxSheet, type TxStep } from "../tx/TxSheet";
import { useBalances } from "../wallet/AccountButton";
import { TokenIcon } from "../TokenIcon";
import { useConnect } from "../wallet/Providers";

type Props = {
  pool: PoolSnapshot;
  lower: number;
  upper: number;
  /** Add to an existing position instead of minting a new one. */
  tokenId?: bigint;
};

const T0 = MAIN_POOL.token0; // USDC
const T1 = MAIN_POOL.token1; // WETH
const fmtP = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: p >= 100 ? 2 : 6 });

export function Deposit({ pool, lower, upper, tokenId }: Props) {
  const { address, isConnected, chainId } = useAccount();
  const { connect } = useConnect();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const bal = useBalances();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [text0, setText0] = useState("");
  const [text1, setText1] = useState("");
  const [open, setOpen] = useState(false);
  const [minted, setMinted] = useState<bigint | null>(null);

  const sqrtP = sqrtFromX96(pool.sqrtPriceX96);
  const tick = pool.tick;
  // Below the range the position is all token0 (USDC); above it, all token1 (WETH).
  const only0 = tick < lower;
  const only1 = tick >= upper;

  const setFrom = (side: 0 | 1, text: string) => {
    const tok = side === 0 ? T0 : T1;
    const other = side === 0 ? T1 : T0;
    side === 0 ? setText0(text) : setText1(text);
    const raw = parseAmount(text, tok.decimals);
    if (raw === null || only0 || only1) return;
    const paired = pairedAmount(sqrtP, lower, upper, side, Number(raw));
    const t = formatAmount(BigInt(Math.ceil(paired)), other.decimals, other.decimals === 6 ? 2 : 6).replace(/,/g, "");
    side === 0 ? setText1(t) : setText0(t);
  };

  const a0 = only1 ? 0n : (parseAmount(text0, T0.decimals) ?? 0n);
  const a1 = only0 ? 0n : (parseAmount(text1, T1.decimals) ?? 0n);
  const L = useMemo(() => {
    const l = liquidityForAmounts(sqrtP, lower, upper, Number(a0), Number(a1));
    return Number.isFinite(l) && l > 0 ? BigInt(Math.floor(l * 0.999)) : 0n; // a hair under, so the pull never exceeds the amounts
  }, [sqrtP, lower, upper, a0, a1]);
  const used = amountsForLiquidity(sqrtP, lower, upper, Number(L));
  const inRange = !only0 && !only1;
  const share = inRange && L > 0n ? Number(L) / (Number(pool.liquidity) + Number(L)) : 0;
  // Share of the deposit's value held in USDC (WETH valued at the pool price, in USDC).
  const v0 = used.amount0 / 10 ** T0.decimals;
  const v1 = (used.amount1 / 10 ** T1.decimals) * displayPrice(pool.u);
  const ratio0 = v0 + v1 > 0 ? v0 / (v0 + v1) : only0 ? 1 : 0;

  const approvals = useLpApprovals([T0, T1], [a0, a1]);
  const range = priceRangeForTicks(lower, upper);

  const short0 = bal.usdc !== undefined && a0 > bal.usdc;
  const short1 = bal.weth !== undefined && a1 > bal.weth;

  const faucet = useFaucet();
  const button = (() => {
    if (!isConnected) return { label: "Connect to add liquidity", act: () => connect() };
    if (chainId !== unichainSepolia.id) return { label: "Switch to Unichain Sepolia", act: () => switchChainAsync({ chainId: unichainSepolia.id }) };
    if (L === 0n) return { label: "Enter an amount", act: undefined };
    // Short of a token: the button gets it from the test faucet instead of dead-ending.
    if (short0 || short1) {
      const need = [short0 && USDC, short1 && WETH].filter(Boolean) as Token[];
      const names = need.map((t) => t.symbol).join(" and ");
      return { label: faucet.busy ? `Getting test ${names}…` : `Get test ${names}`, act: faucet.busy ? undefined : () => void faucet.claim(need) };
    }
    return { label: "Review", act: () => setOpen(true) };
  })();

  const steps: TxStep[] = [
    ...approvals.steps.flatMap((s, i) => {
      const amt = i === 0 ? a0 : a1;
      return [
        {
          key: `erc-${s.token.symbol}`,
          label: `Allow Permit2 to use your ${s.token.symbol}`,
          skip: !s.needsErc20,
          run: () =>
            writeContractAsync({ address: s.token.address, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256], chainId: unichainSepolia.id }),
        },
        {
          key: `p2-${s.token.symbol}`,
          label: `Allow the position manager to take ${formatAmount(amt, s.token.decimals)} ${s.token.symbol}`,
          skip: !s.needsPermit2,
          run: () =>
            writeContractAsync({
              address: PERMIT2,
              abi: permit2Abi,
              functionName: "approve",
              args: [s.token.address, POSITION_MANAGER, amt, Math.floor(Date.now() / 1000) + 1800],
              chainId: unichainSepolia.id,
            }),
        },
      ];
    }),
    {
      key: "lp",
      label: tokenId ? "Add liquidity" : "Create the position",
      run: async () => {
        const data = tokenId
          ? increaseCalldata({ tokenId, liquidity: L, amount0Max: a0, amount1Max: a1, owner: address! })
          : mintCalldata({ lower, upper, liquidity: L, amount0Max: a0, amount1Max: a1, owner: address! });
        const hash = await sendTransactionAsync({ to: POSITION_MANAGER, data, chainId: unichainSepolia.id, gas: 1_500_000n });
        if (!tokenId) {
          const rc = await publicClient.waitForTransactionReceipt({ hash });
          const logs = parseEventLogs({ abi: parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed id)"]), logs: rc.logs });
          const mint = logs.find((l) => l.address.toLowerCase() === POSITION_MANAGER.toLowerCase());
          if (mint) setMinted(mint.args.id);
        }
        return hash;
      },
    },
  ];

  const tokenField = (side: 0 | 1, tok: Token, text: string, locked: boolean, balance: bigint | undefined) => (
    <div className="field dep-field" data-locked={locked || undefined}>
      <div className="field-row">
        <input
          className="amount tnum"
          name={`deposit-${tok.symbol.toLowerCase()}`}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          aria-label={`${tok.symbol} to deposit`}
          value={locked ? "" : text}
          disabled={locked}
          onChange={(e) => setFrom(side, e.target.value.replace(/[^\d.]/g, ""))}
        />
        <span className="token-chip static">
          <TokenIcon symbol={tok.symbol} />
          {tok.symbol}
        </span>
      </div>
      <div className="field-foot">
        {locked ? (
          <span>Not needed: the range is entirely {side === 0 ? "below" : "above"} the price</span>
        ) : (
          <>
            {balance !== undefined ? <span className="num">Balance {formatBalance(balance, tok.decimals)}</span> : <span />}
            {balance ? (
              <button type="button" className="max-btn" onClick={() => setFrom(side, formatAmount(balance, tok.decimals, tok.decimals).replace(/,/g, ""))}>
                Max
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="deposit">
      <h3 className="dep-title">Deposit</h3>
      {tokenField(0, USDC, text0, only1, bal.usdc)}
      {tokenField(1, WETH, text1, only0, bal.weth)}
      {L > 0n ? (
        <div className="dep-ratio" aria-label={`Deposit split: ${Math.round(ratio0 * 100)}% USDC, ${100 - Math.round(ratio0 * 100)}% WETH by value`}>
          <span className="ratio-bar">
            <span style={{ width: `${(ratio0 * 100).toFixed(1)}%` }} />
          </span>
          <span className="num ratio-label">
            {Math.round(ratio0 * 100)}% USDC, {100 - Math.round(ratio0 * 100)}% WETH by value
          </span>
        </div>
      ) : null}
      <div className="dep-estimate">
        {inRange ? (
          <p>
            <b className="num">{(share * 100).toFixed(share < 0.01 ? 3 : 1)}%</b> of in-range liquidity: your share of every fee and charge while the price is in your range (at today’s liquidity).
          </p>
        ) : (
          <p>Out of range now: this position earns nothing until the price moves into it.</p>
        )}
      </div>
      <div className="dep-action">
      <button type="button" className="btn btn-primary btn-block" disabled={!button.act} onClick={button.act}>
        {button.label}
      </button>
      </div>

      <TxSheet
        open={open}
        onOpenChange={setOpen}
        title={tokenId ? "Review: add liquidity" : "Review: new position"}
        confirmLabel={tokenId ? "Add liquidity" : "Create position"}
        doneToast={tokenId ? `Added ${formatAmount(a0, 6, 2)} USDC and ${formatAmount(a1, 18, 6)} WETH to position #${tokenId}` : "Position created"}
        steps={steps}
        onDone={() => {
          qc.invalidateQueries({ queryKey: ["myPositions"] });
          noteOwnWrite(); // read the new liquidity from the chain until the index has it
          qc.invalidateQueries({ queryKey: ["bands"] });
          approvals.refetch();
          bal.refetch();
        }}
        warning={!inRange ? "This range doesn’t include the current price, so it won’t earn until the price moves into it." : undefined}
        review={
          <>
            <ReviewRow label="Pool" value="USDC/WETH, Pawtom, 4.5 bps" />
            <ReviewRow label="Range (USDC per WETH)" value={`${fmtP(range.min)} to ${fmtP(range.max)}`} />
            <ReviewRow label="Deposit USDC" value={formatAmount(a0, 6, 2)} />
            <ReviewRow label="Deposit WETH" value={formatAmount(a1, 18, 6)} />
            <ReviewRow label="Share of each charge, now" value={`${(share * 100).toFixed(share < 0.01 ? 3 : 1)}%`} strong />
            <ReviewRow label="Network cost" value="under 0.0001 ETH" />
          </>
        }
        success={
          <>
            <p className="tx-done-title">{tokenId ? "Liquidity added" : "Position created"}</p>
            <p className="tx-done-sub">It earns the LP fee and every Pawtom charge while the price is in range.</p>
            {minted ? (
              <button type="button" className="btn btn-primary" onClick={() => nav(`/pool/${minted}`, { viewTransition: true })}>
                View position #{minted.toString()}
              </button>
            ) : null}
          </>
        }
      />
    </div>
  );
}

