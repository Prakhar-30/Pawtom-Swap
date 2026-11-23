import "../styles/pool.css";

import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { getAddress, isAddress, type Address } from "viem";
import { useAccount, useBalance, useReadContracts } from "wagmi";
import {
  EXPLORER,
  USDC,
  WETH,
  erc20Abi,
  unichainSepolia,
} from "../lib/contracts";
import {
  resolveAddress,
  useMyPositions,
  useMySwaps,
  type MySwap,
} from "../lib/dashboard";
import { supabaseEnabled } from "../lib/supabase";
import { formatAmount, formatBalance } from "../lib/quote";
import { usePool } from "../lib/usePool";
import { useUrlState } from "../lib/urlState";
import { useFaucet } from "../lib/useFaucet";
import { PawtomEmpty } from "../components/art/Scenes";
import { PositionRow, PositionSkeleton } from "../components/pool/PositionRow";
import { LoadError } from "../components/LoadError";
import { useConnect } from "../components/wallet/Providers";
import { Avatar } from "../components/wallet/Avatar";
import { TokenIcon } from "../components/TokenIcon";

export const meta = () => [{ title: "Portfolio on Pawtom" }];

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const abs = (v: bigint) => (v < 0n ? -v : v);

function AddressForm({ initial = "" }: { initial?: string }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nav = useNavigate();
  return (
    <form
      className="addr-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const t = text.trim();
          if (!t) {
            setError("Enter a 0x address or an ENS name ending in .eth.");
            setBusy(false);
            return;
          }
          const a = await resolveAddress(t);
          if (a) nav(`/portfolio/${a}`, { viewTransition: true });
          else if (/\.eth$/i.test(t))
            setError(`${t} has no Ethereum address set. Try its 0x address.`);
          else setError("Enter a 0x address or an ENS name ending in .eth.");
        } catch {
          setError("Could not resolve that ENS name. Try the 0x address.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor="addr" className="visually-hidden">
        Address or ENS name
      </label>
      <input
        id="addr"
        name="address"
        className="text-input mono"
        placeholder="0x… or name.eth"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      <button type="submit" className="btn" disabled={busy}>
        {busy ? "Looking up…" : "View"}
      </button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function Empty() {
  const { isConnected, address } = useAccount();
  const { connect } = useConnect();
  const nav = useNavigate();
  useEffect(() => {
    if (isConnected && address)
      nav(`/portfolio/${address}`, { replace: true, viewTransition: true });
  }, [isConnected, address, nav]);
  return (
    <main id="main" className="dash">
      <section className="panel portfolio-gate" aria-labelledby="gate-title">
        <PawtomEmpty size={160} />
        <h1 id="gate-title">
          See what your swaps paid and your positions earn
        </h1>
        <p>
          Connect to see the charges your swaps paid to LPs, and the share of
          every charge your positions earn.
        </p>
        <div className="empty-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => connect()}
          >
            Connect a wallet
          </button>
          <Link to="/swap?in=USDC&amount=1000" className="btn" viewTransition>
            Try a simulated swap
          </Link>
        </div>
        <div className="gate-lookup">
          <p className="gate-or">Or look up any address, read-only</p>
          <AddressForm />
        </div>
      </section>
    </main>
  );
}

function SwapRow({ s }: { s: MySwap }) {
  const usdcPaid = s.usdc < 0n;
  const charged = s.charge0 > 0n || s.charge1 > 0n;
  return (
    <tr data-charged={charged || undefined}>
      <td className="num">
        {new Date(s.time * 1000).toLocaleString(undefined, {
          dateStyle: "short",
          timeStyle: "short",
        })}
      </td>
      <td className="num">
        {usdcPaid
          ? `${formatAmount(abs(s.usdc), 6, 2)} USDC`
          : `${formatAmount(abs(s.weth), 18, 5)} WETH`}
      </td>
      <td className="num">
        {usdcPaid
          ? `${formatAmount(abs(s.weth), 18, 5)} WETH`
          : `${formatAmount(abs(s.usdc), 6, 2)} USDC`}
      </td>
      <td className="num charge-cell">
        {charged
          ? [
              s.charge0 > 0n ? `${formatAmount(s.charge0, 6, 4)} USDC` : "",
              s.charge1 > 0n ? `${formatAmount(s.charge1, 18, 6)} WETH` : "",
            ]
              .filter(Boolean)
              .join(", ")
          : "none"}
      </td>
      <td>
        <a
          href={`${EXPLORER}/tx/${s.tx}`}
          target="_blank"
          rel="noreferrer"
          className="mono tx-link"
        >
          {short(s.tx)}
        </a>
      </td>
    </tr>
  );
}

/** Balances of any address (the viewed one, not only the connected wallet). */
function useAddressBalances(address: Address | null) {
  const eth = useBalance({
    address: address ?? undefined,
    chainId: unichainSepolia.id,
    query: { enabled: !!address, refetchInterval: 15_000 },
  });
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
    USDC: tokens.data?.[0]?.result as bigint | undefined,
    WETH: tokens.data?.[1]?.result as bigint | undefined,
    ETH: eth.data?.value,
  };
}

function Holdings({ address }: { address: Address }) {
  const bal = useAddressBalances(address);
  const rows: [string, bigint | undefined, number, string][] = [
    ["USDC", bal.USDC, 6, "Test USDC"],
    ["WETH", bal.WETH, 18, "Test WETH"],
    ["ETH", bal.ETH, 18, "Sepolia ETH, for gas"],
  ];
  return (
    <ul className="holdings" aria-label="Balances">
      {rows.map(([sym, v, d, name]) => (
        <li key={sym}>
          <TokenIcon symbol={sym} />
          <span className="h-name">
            <b>{sym}</b>
            <small>{name}</small>
          </span>
          <span className="num h-val">
            {v === undefined ? (
              <span className="skeleton skeleton-text" />
            ) : (
              formatBalance(v, d)
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function Portfolio() {
  const params = useParams();
  const raw = params.address ?? "";
  const address = isAddress(raw) ? getAddress(raw) : null;
  const { data: pool } = usePool();
  const swaps = useMySwaps(address);
  const positions = useMyPositions(address, pool?.tick, pool?.liquidity);
  const [filter, setFilter] = useUrlState("swaps", "all", [
    "all",
    "charged",
  ] as const);
  const chargedOnly = filter === "charged";
  const setChargedOnly = (v: boolean) => setFilter(v ? "charged" : "all");
  const { address: me } = useAccount();
  const faucet = useFaucet();

  if (!raw) return <Empty />;
  if (!address)
    return (
      <main id="main" className="dash dash-empty">
        <h1>That’s not an address</h1>
        <AddressForm initial={raw} />
      </main>
    );

  const all = swaps.data ?? [];
  const isCharged = (s: MySwap) => s.charge0 > 0n || s.charge1 > 0n;
  const rows = chargedOnly ? all.filter(isCharged) : all;
  const paid0 = all.reduce((a, s) => a + s.charge0, 0n);
  const paid1 = all.reduce((a, s) => a + s.charge1, 0n);
  const charged = all.filter(isCharged).length;
  const pos = positions.data ?? [];
  const inRange = pos.filter((p) => p.inRange);
  const share = inRange.reduce((a, p) => a + p.share, 0);
  const isMe = me?.toLowerCase() === address.toLowerCase();
  const paidText =
    paid0 === 0n && paid1 === 0n
      ? "None"
      : [
          paid0 > 0n ? `${formatAmount(paid0, 6, 2)} USDC` : "",
          paid1 > 0n ? `${formatAmount(paid1, 18, 5)} WETH` : "",
        ]
          .filter(Boolean)
          .join(" + ");
  const facts: [string, string | null][] = [
    ["Charged swaps", swaps.isLoading ? null : `${charged} of ${all.length}`],
    ["Paid to LPs", swaps.isLoading ? null : paidText],
    [
      "In range",
      positions.isLoading || !pool
        ? null
        : `${inRange.length} of ${pos.length}`,
    ],
    [
      "Share of charges",
      positions.isLoading || !pool
        ? null
        : `${(share * 100).toFixed(share > 0 && share < 0.01 ? 3 : 1)}%`,
    ],
  ];

  // Laid out like a wallet portfolio (Uniswap, Zerion): who this is and what they hold in a column on the left; the
  // numbers, positions and activity on the right.
  return (
    <main id="main" className="dash pf-layout">
      <aside className="pf-profile panel" aria-labelledby="pf-title">
        <Avatar address={address} size={72} />
        <div className="pf-who">
          <h1 id="pf-title">{isMe ? "Your portfolio" : "Portfolio"}</h1>
          <p className="mono pf-addr">{short(address)}</p>
          <p className="pool-sub">
            {isMe ? null : "Read-only view. "}
            <a
              href={`${EXPLORER}/address/${address}`}
              target="_blank"
              rel="noreferrer"
              className="text-link"
            >
              View on the explorer
            </a>
          </p>
        </div>
        {isMe ? (
          <div className="pf-actions">
            <Link
              to="/pool/new"
              className="btn btn-primary pool-cta"
              viewTransition
            >
              New position
            </Link>
            <button
              type="button"
              className="btn"
              onClick={() => void faucet.claim()}
              disabled={faucet.busy}
            >
              {faucet.busy ? "Getting test tokens…" : "Get test tokens"}
            </button>
          </div>
        ) : null}
        <h2 className="pf-sub">Balances</h2>
        <Holdings address={address} />
        <details className="pf-lookup">
          <summary>Look up another address</summary>
          <AddressForm />
        </details>
      </aside>

      <div className="pf-main">
        <dl className="kpis" aria-label="Summary">
          {facts.map(([k, v]) => (
            <div
              key={k}
              className="kpi"
              data-lp={
                k === "Paid to LPs" || k === "Share of charges" || undefined
              }
            >
              <dt>{k}</dt>
              <dd className="num">
                {v ?? <span className="skeleton skeleton-text" />}
              </dd>
            </div>
          ))}
        </dl>

        <section className="panel" aria-labelledby="pos-title">
          <header className="panel-head">
            <h2 id="pos-title">Liquidity positions</h2>
          </header>
          {!positions.data &&
          (positions.isError || positions.failureCount > 0) ? (
            <LoadError
              what="positions"
              onRetry={() => positions.refetch({ cancelRefetch: true })}
            />
          ) : positions.isLoading || !pool ? (
            <PositionSkeleton />
          ) : pos.length === 0 ? (
            <div className="panel-empty">
              <p>
                No positions in the Pawtom pool
                {isMe
                  ? " yet. A position earns the LP fee plus every Pawtom charge while the price is in its range."
                  : "."}
              </p>
              {isMe ? (
                <Link to="/pool/new" className="text-link" viewTransition>
                  Open a position
                </Link>
              ) : null}
            </div>
          ) : (
            <ul className="pos-list" aria-label="Positions">
              {pos.map((p) => (
                <PositionRow
                  key={p.tokenId.toString()}
                  p={p}
                  pool={pool}
                  owner={address}
                />
              ))}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="swaps-title">
          <header className="panel-head">
            <h2 id="swaps-title">Activity</h2>
            <div
              className="seg seg-compact"
              role="radiogroup"
              aria-label="Filter swaps"
            >
              {(
                [
                  [false, "All"],
                  [true, "Charged"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={chargedOnly === v}
                  className="seg-btn"
                  data-on={chargedOnly === v || undefined}
                  onClick={() => setChargedOnly(v)}
                >
                  {label}
                </button>
              ))}
            </div>
          </header>
          {!swaps.data && (swaps.isError || swaps.failureCount > 0) ? (
            <LoadError
              what="swap history from Blockscout"
              onRetry={() => swaps.refetch({ cancelRefetch: true })}
            />
          ) : swaps.isLoading ? (
            <div className="table-skeleton" aria-busy="true">
              {Array.from({ length: 4 }, (_, i) => (
                <span key={i} className="skeleton" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="panel-empty">
              <p>
                {all.length === 0
                  ? "No swaps through the Pawtom pool from this address yet."
                  : "None of these swaps paid a charge: each stayed inside the dead zone."}
              </p>
              {all.length === 0 ? (
                <Link viewTransition to="/swap" className="text-link">
                  Make a swap
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="table-wrap scroll-mask-x">
              <table className="table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th className="n">Paid</th>
                    <th className="n">Received</th>
                    <th className="n">Charge to LPs</th>
                    <th>Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s, i) => (
                    <SwapRow key={`${s.tx}-${i}`} s={s} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="panel-foot">
            {supabaseEnabled
              ? "Every swap this address has sent through the Pawtom pool."
              : "This view checks the address’s latest 200 transactions for Pawtom swaps."}
          </p>
        </section>
      </div>
    </main>
  );
}
