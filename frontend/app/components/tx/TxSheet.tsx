import "../../styles/tx.css";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Drawer } from "vaul";
import { EXPLORER } from "../../lib/contracts";
import { PawtomLive } from "../art/PawtomLive";
import { catMood } from "../../lib/companion";
import { publicClient } from "../../lib/chain";

// One review-and-progress sheet for every transaction (swap, add, collect, remove). It shows what will happen, then
// runs each step in order with its own state: approvals, the signature, the block, done. A bottom sheet on phones (swipe
// to dismiss), a side sheet on desktop. The system back gesture closes it.

export type TxStep = {
  key: string;
  label: string;
  /** Sends the transaction and returns its hash, or returns nothing for a step with no transaction. */
  run: () => Promise<`0x${string}` | void>;
  /** Skip a step that is already satisfied (an approval that exists). */
  skip?: boolean;
};

type State = "idle" | "active" | "waiting" | "done" | "error" | "skipped";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  review: ReactNode;
  steps: TxStep[];
  confirmLabel: string;
  success: ReactNode;
  warning?: ReactNode;
  onDone?: () => void;
};

function useIsPhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(max-width: 768px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

const errorText = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (/rejected|denied/i.test(m)) return "You cancelled it in your wallet. Nothing was sent.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for gas. Get test ETH from a Unichain Sepolia faucet.";
  return m.split("\n")[0].slice(0, 220);
};

export function TxSheet({ open, onOpenChange, title, review, steps, confirmLabel, success, warning, onDone }: Props) {
  const phone = useIsPhone();
  const [states, setStates] = useState<Record<string, State>>({});
  const [hashes, setHashes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"review" | "running" | "done">("review");
  const running = useRef(false);

  useEffect(() => {
    if (open) {
      setStates({});
      setHashes({});
      setError(null);
      setPhase("review");
    }
  }, [open]);

  // Predictive back: the open sheet owns one history entry.
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useEffect(() => {
    if (!open) return;
    history.pushState({ sheet: true }, "");
    const onPop = () => close();
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (history.state?.sheet) history.back();
    };
  }, [open, close]);

  const go = async () => {
    if (running.current) return; // idempotent: one run at a time
    running.current = true;
    setPhase("running");
    setError(null);
    catMood("pending");
    try {
      for (const s of steps) {
        if (states[s.key] === "done") continue;
        if (s.skip) {
          setStates((x) => ({ ...x, [s.key]: "skipped" }));
          continue;
        }
        setStates((x) => ({ ...x, [s.key]: "active" }));
        const hash = await s.run();
        if (hash) {
          setHashes((x) => ({ ...x, [s.key]: hash }));
          setStates((x) => ({ ...x, [s.key]: "waiting" }));
          const rc = await publicClient.waitForTransactionReceipt({ hash });
          if (rc.status !== "success") throw new Error("The transaction reverted on chain.");
        }
        setStates((x) => ({ ...x, [s.key]: "done" }));
      }
      setPhase("done");
      catMood("happy");
      onDone?.();
    } catch (e) {
      setError(errorText(e));
      catMood("error");
      setStates((x) => {
        const k = steps.find((s) => x[s.key] === "active" || x[s.key] === "waiting")?.key;
        return k ? { ...x, [k]: "error" } : x;
      });
      setPhase("review");
    } finally {
      running.current = false;
    }
  };

  const visible = steps.filter((s) => !s.skip);
  const body = (
    <div className="tx-body">
      {phase !== "done" ? (
        <>
          <div className="tx-review">{review}</div>
          {warning ? <div className="tx-warning">{warning}</div> : null}
          {phase === "running" || error ? (
            <div className="tx-cat" aria-hidden>
              <PawtomLive size={72} mood={phase === "running" ? "pending" : "error"} key={phase === "running" ? "run" : error} />
            </div>
          ) : null}
          {visible.length > 1 || phase === "running" ? (
            <ol className="tx-steps" aria-label="Steps">
              {visible.map((s, i) => {
                const st = states[s.key] ?? "idle";
                return (
                  <li key={s.key} data-state={st}>
                    <span className="tx-step-mark" aria-hidden>
                      {st === "done" ? "✓" : i + 1}
                    </span>
                    <span className="tx-step-label">
                      {s.label}
                      {st === "active" ? <span className="tx-step-sub">Confirm in your wallet</span> : null}
                      {st === "waiting" ? <span className="tx-step-sub">Waiting for the block</span> : null}
                    </span>
                    {hashes[s.key] ? (
                      <a href={`${EXPLORER}/tx/${hashes[s.key]}`} target="_blank" rel="noreferrer" className="tx-step-link">
                        View
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          ) : null}
          {error ? (
            <p className="tx-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" className="btn btn-primary tx-confirm" disabled={phase === "running"} onClick={go}>
            {phase === "running" ? "Working…" : error ? "Try again" : confirmLabel}
          </button>
        </>
      ) : (
        <div className="tx-done">
          <DoneCat />
          {success}
          {Object.values(hashes).length ? (
            <a href={`${EXPLORER}/tx/${Object.values(hashes).at(-1)}`} target="_blank" rel="noreferrer" className="text-link">
              View the transaction on the explorer
            </a>
          ) : null}
          <button type="button" className="btn tx-confirm" onClick={close}>
            Done
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} direction={phone ? "bottom" : "right"} dismissible={phase !== "running"}>
      <Drawer.Portal>
        <Drawer.Overlay className="tx-overlay" />
        <Drawer.Content className={phone ? "tx-sheet tx-sheet-bottom" : "tx-sheet tx-sheet-right"} aria-describedby={undefined}>
          {phone ? <div className="tx-grip" aria-hidden /> : null}
          <header className="tx-head">
            <Drawer.Title className="tx-title">{phase === "done" ? "Done" : title}</Drawer.Title>
            {phase !== "running" ? (
              <button type="button" className="icon-btn" onClick={close} aria-label="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                  <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            ) : null}
          </header>
          {body}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/** A review row: label on the left, value on the right. */
export function ReviewRow({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="review-row" data-strong={strong || undefined}>
      <span>{label}</span>
      <span className="num">{value}</span>
    </div>
  );
}

/** Success: the cat arrives still superposed and, a beat later, is measured: the rings collapse into solid ink. */
function DoneCat() {
  const [measured, setMeasured] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMeasured(true), 80);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="tx-done-mark" aria-hidden>
      <PawtomLive size={112} mood={measured ? "happy" : "pending"} />
    </div>
  );
}
