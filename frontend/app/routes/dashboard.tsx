import "../styles/dashboard.css";

import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { getAddress, isAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import { EXPLORER, USDC, WETH } from "../lib/contracts";
import { resolveAddress, useMyPositions, useMySwaps, type MySwap } from "../lib/dashboard";
import { formatAmount } from "../lib/quote";
import { usePool } from "../lib/usePool";
import { PawGlyph } from "../components/PawGlyph";
import { useConnect } from "../components/wallet/Providers";

export const meta = () => [{ title: "Dashboard on Pawtom" }];

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const abs = (v: bigint) => (v < 0n ? -v : v);

function useWatchlist() {
  const [list, setList] = useState<Address[]>([]);
  useEffect(() => {
    try {
      setList(JSON.parse(localStorage.getItem("pawtom-watch") ?? "[]"));
    } catch {
      /* storage unavailable */
    }
  }, []);
  const save = (next: Address[]) => {
    setList(next);
    try {
      localStorage.setItem("pawtom-watch", JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };
  return { list, save };
}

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
          const a = await resolveAddress(text);
          if (!a) setError("Enter a 0x address or an ENS name.");
          else nav(`/dashboard/${a}`, { viewTransition: true });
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
        className="text-input mono"
        placeholder="0x… or name.eth"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      <button type="submit" className="btn" disabled={busy || !text.trim()}>
        {busy ? "Looking up" : "View"}
      </button>
      {error ? <p className="form-error">{error}</p> : null}
    </form>
  );
}

function Empty() {
  const { isConnected, address } = useAccount();
  const { connect } = useConnect();
  const nav = useNavigate();
  useEffect(() => {
    if (isConnected && address) nav(`/dashboard/${address}`, { replace: true });
  }, [isConnected, address, nav]);
  return (
    <main className="dash dash-empty">
      <PawGlyph size={64} className="dash-glyph" />
      <h1>See what an address paid and earned</h1>
      <p className="dash-lede">
        Swaps through Pawtom and the charge each one paid, and liquidity positions with the share of every charge they
        receive. Read-only: paste any address, no wallet needed.
      </p>
      <AddressForm />
      <p className="dash-or">
        or{" "}
        <button type="button" className="text-link as-button" onClick={() => connect()}>
          connect a wallet
        </button>{" "}
        to open your own.
      </p>
    </main>
  );
}

function SwapRow({ s }: { s: MySwap }) {
  const usdcPaid = s.usdc < 0n;
  const charged = s.charge0 > 0n || s.charge1 > 0n;
  return (
    <tr data-charged={charged || undefined}>
      <td className="tnum">{new Date(s.time * 1000).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}</td>
      <td className="tnum">
        {usdcPaid ? `${formatAmount(abs(s.usdc), 6, 2)} USDC` : `${formatAmount(abs(s.weth), 18, 5)} WETH`}
      </td>
      <td className="tnum">
        {usdcPaid ? `${formatAmount(abs(s.weth), 18, 5)} WETH` : `${formatAmount(abs(s.usdc), 6, 2)} USDC`}
      </td>
      <td className="tnum charge-cell">
        {charged
          ? [s.charge0 > 0n ? `${formatAmount(s.charge0, 6, 4)} USDC` : "", s.charge1 > 0n ? `${formatAmount(s.charge1, 18, 6)} WETH` : ""]
              .filter(Boolean)
              .join(", ")
          : "none"}
      </td>
      <td>
        <a href={`${EXPLORER}/tx/${s.tx}`} target="_blank" rel="noreferrer" className="mono tx-link">
          {short(s.tx)}
        </a>
      </td>
    </tr>
  );
}

export default function Dashboard() {
  const params = useParams();
  const raw = params.address ?? "";
  const address = isAddress(raw) ? getAddress(raw) : null;
  const { data: pool } = usePool();
  const swaps = useMySwaps(address);
  const positions = useMyPositions(address, pool?.tick, pool?.liquidity);
  const [chargedOnly, setChargedOnly] = useState(false);
  const { list, save } = useWatchlist();
  const { address: me } = useAccount();

  if (!raw) return <Empty />;
  if (!address)
    return (
      <main className="dash dash-empty">
        <h1>That is not an address</h1>
        <AddressForm initial={raw} />
      </main>
    );

  const rows = (swaps.data ?? []).filter((s) => !chargedOnly || s.charge0 > 0n || s.charge1 > 0n);
  const all = swaps.data ?? [];
  const paid0 = all.reduce((a, s) => a + s.charge0, 0n);
  const paid1 = all.reduce((a, s) => a + s.charge1, 0n);
  const charged = all.filter((s) => s.charge0 > 0n || s.charge1 > 0n).length;
  const pos = positions.data ?? [];
  const inRange = pos.filter((p) => p.inRange);
  const share = inRange.reduce((a, p) => a + p.share, 0);
  const watched = list.includes(address);
  const isMe = me?.toLowerCase() === address.toLowerCase();

  const toggleWatch = () => {
    if (watched) {
      const prev = list;
      save(list.filter((a) => a !== address));
      toast("Removed from saved addresses", { action: { label: "Undo", onClick: () => save(prev) } });
    } else save([address, ...list].slice(0, 12));
  };

  return (
    <main className="dash">
      <header className="dash-head">
        <div>
          <h1 className="mono dash-addr">{isMe ? "Your dashboard" : short(address)}</h1>
          <p className="dash-sub">
            <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer" className="mono">
              {address}
            </a>
          </p>
        </div>
        <div className="dash-head-actions">
          <button type="button" className="btn btn-sm" onClick={toggleWatch}>
            {watched ? "Saved" : "Save address"}
          </button>
          <AddressForm />
        </div>
      </header>

      <section className="roles" aria-label="Summary">
        <div className="role">
          <h2>As a trader</h2>
          {swaps.isLoading ? (
            <span className="skeleton" />
          ) : (
            <dl>
              <div>
                <dt>Swaps through Pawtom</dt>
                <dd className="num">{all.length}</dd>
              </div>
              <div>
                <dt>Charged</dt>
                <dd className="num">{charged}</dd>
              </div>
              <div>
                <dt>Charges paid to LPs</dt>
                <dd className="num">
                  {formatAmount(paid0, 6, 4)} USDC, {formatAmount(paid1, 18, 6)} WETH
                </dd>
              </div>
            </dl>
          )}
        </div>
        <div className="role">
          <h2>As a liquidity provider</h2>
          {positions.isLoading || !pool ? (
            <span className="skeleton" />
          ) : (
            <dl>
              <div>
                <dt>Positions in the Pawtom pool</dt>
                <dd className="num">{pos.length}</dd>
              </div>
              <div>
                <dt>In range now</dt>
                <dd className="num">{inRange.length}</dd>
              </div>
              <div>
                <dt>Share of each charge, now</dt>
                <dd className="num lp-figure">{(share * 100).toFixed(share < 0.01 ? 3 : 1)}%</dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="swaps-title">
        <header className="panel-head">
          <h2 id="swaps-title">Swaps</h2>
          <label className="check">
            <input type="checkbox" checked={chargedOnly} onChange={(e) => setChargedOnly(e.target.checked)} /> Charged only
          </label>
        </header>
        {swaps.isLoading ? (
          <div className="table-skeleton">
            {Array.from({ length: 4 }, (_, i) => (
              <span key={i} className="skeleton" />
            ))}
          </div>
        ) : swaps.isError ? (
          <p className="panel-empty">Could not read history from Blockscout. It retries on its own.</p>
        ) : rows.length === 0 ? (
          <div className="panel-empty">
            <p>{all.length === 0 ? "No swaps through the Pawtom pool from this address yet." : "No charged swaps."}</p>
            <Link to="/swap" className="text-link">
              Make a swap
            </Link>
          </div>
        ) : (
          <div className="table-wrap scroll-mask">
            <table className="table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Paid</th>
                  <th>Received</th>
                  <th>Charge to LPs</th>
                  <th>Tx</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <SwapRow key={s.tx} s={s} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="panel-foot">Pawtom swaps among the address's latest 200 transactions (up to 25 shown), read from Blockscout until the indexer ships.</p>
      </section>

      <section className="panel" aria-labelledby="pos-title">
        <header className="panel-head">
          <h2 id="pos-title">Liquidity</h2>
        </header>
        {positions.isLoading || !pool ? (
          <div className="table-skeleton">
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        ) : pos.length === 0 ? (
          <p className="panel-empty">No positions in the Pawtom pool. Positions minted through the v4 PositionManager appear here.</p>
        ) : (
          <ul className="positions">
            {pos.map((p) => {
              const lo = Math.min(p.tickLower, pool.tick - 1);
              const hi = Math.max(p.tickUpper, pool.tick + 1);
              const pad = (hi - lo) * 0.15 || 10;
              const a = lo - pad;
              const span = hi + pad - a;
              const x = (t: number) => `${(((t - a) / span) * 100).toFixed(2)}%`;
              return (
                <li key={p.tokenId.toString()} className="position" data-in={p.inRange || undefined}>
                  <div className="pos-meta">
                    <span className="mono">#{p.tokenId.toString()}</span>
                    <span className="pos-state">{p.inRange ? "In range: earns charges" : "Out of range: earns nothing now"}</span>
                    <span className="num pos-share">{p.inRange ? `${(p.share * 100).toFixed(p.share < 0.01 ? 3 : 1)}% of each charge` : ""}</span>
                  </div>
                  <div className="range" aria-label={`Range ticks ${p.tickLower} to ${p.tickUpper}, pool at ${pool.tick}`}>
                    <span className="range-band" style={{ left: x(p.tickLower), width: `calc(${x(p.tickUpper)} - ${x(p.tickLower)})` }} />
                    <span className="range-now" style={{ left: x(pool.tick) }} />
                  </div>
                  <div className="range-scale tnum">
                    <span>tick {p.tickLower}</span>
                    <span>pool at {pool.tick}</span>
                    <span>tick {p.tickUpper}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="panel-foot">
          Share is this position's part of the pool's in-range liquidity: the part of every charge it receives while the price stays in its range.
          Token amounts: {USDC.symbol}/{WETH.symbol}.
        </p>
      </section>

      {list.length > 0 ? (
        <section className="panel" aria-labelledby="watch-title">
          <header className="panel-head">
            <h2 id="watch-title">Saved addresses</h2>
          </header>
          <ul className="watch">
            {list.map((a) => (
              <li key={a}>
                <Link to={`/dashboard/${a}`} className="mono" viewTransition>
                  {short(a)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
