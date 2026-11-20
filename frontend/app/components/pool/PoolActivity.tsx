import { EXPLORER } from "../../lib/contracts";
import { useAnalytics, type PoolSwap } from "../../lib/analytics";
import { formatAmount } from "../../lib/quote";
import { useNow } from "../../lib/usePool";
import { LoadError } from "../LoadError";

// The pool's trade tape: every swap through the Pawtom pool, newest first, with what it paid to LPs. Read from the
// full on-chain history (the same source as Analytics), so it is never empty just because the testnet was quiet for
// a couple of hours. Used under the chart on Swap and on the Pool page.

const abs = (v: bigint) => (v < 0n ? -v : v);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function ago(t: number, now: number) {
  const s = Math.max(0, now - t);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Row({ s, now }: { s: PoolSwap; now: number }) {
  // Deltas are from the swapper's side: a negative USDC delta means USDC was paid in, so WETH was bought.
  const buy = s.usdc < 0n;
  const charged = s.charge0 > 0n || s.charge1 > 0n;
  return (
    <tr data-charged={charged || undefined}>
      <td className="num act-time">{ago(s.time, now)}</td>
      <td>
        <span className="act-side" data-side={buy ? "buy" : "sell"}>
          {buy ? "Buy WETH" : "Sell WETH"}
        </span>
      </td>
      <td className="num n">{formatAmount(abs(s.usdc), 6, 2)} USDC</td>
      <td className="num n">{formatAmount(abs(s.weth), 18, 5)} WETH</td>
      <td className="num n charge-cell">{charged ? `${s.chargeUsdc < 0.0001 ? "<0.0001" : s.chargeUsdc.toFixed(4)} USDC` : "none"}</td>
      <td>
        <a href={`${EXPLORER}/tx/${s.tx}`} target="_blank" rel="noreferrer" className="mono tx-link">
          {short(s.tx)}
        </a>
      </td>
    </tr>
  );
}

export function PoolActivity({ limit = 25, label }: { limit?: number; label: string }) {
  const { data, isLoading, isError, failureCount, refetch } = useAnalytics();
  const now = useNow();
  if (!data && (isError || failureCount > 0)) return <LoadError what="the pool’s swaps from Blockscout" onRetry={() => refetch({ cancelRefetch: true })} />;
  if (isLoading || !data)
    return (
      <div className="table-skeleton" aria-busy="true">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className="skeleton" />
        ))}
      </div>
    );
  const rows = [...data.swaps].sort((a, b) => b.time - a.time || b.block - a.block).slice(0, limit);
  if (!rows.length) return <p className="panel-empty">No swaps through the pool yet. Simulate one, or make the first.</p>;
  return (
    <div className="table-wrap act-wrap scroll-mask-x">
      <table className="table act-table" aria-label={label}>
        <thead>
          <tr>
            <th>Time</th>
            <th>Type</th>
            <th className="n">USDC</th>
            <th className="n">WETH</th>
            <th className="n">Charge to LPs</th>
            <th>Tx</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => (
            // One transaction can hold two swaps, so the hash alone is not a unique key.
            <Row key={`${s.tx}-${i}`} s={s} now={now} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
