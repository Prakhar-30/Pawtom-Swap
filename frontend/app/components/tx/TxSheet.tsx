import "../../styles/tx.css";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Drawer } from "vaul";
import { TxLoader, type LoaderStep } from "./TxLoader";
import { catMood } from "../../lib/companion";
import { publicClient } from "../../lib/chain";
import { notify } from "../../lib/notify";
import { errorText } from "../../lib/txRunner";

// One review sheet for every transaction (swap, add, collect, remove). It shows what will happen; confirming opens
// the glass loader (TxLoader), which runs each step in order with its own state and the cat acting it out. Closing the
// loader after success leaves a toast saying what happened, linked to the transaction. A bottom sheet on phones
// (swipe to dismiss), a side sheet on desktop. The system back gesture closes it.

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
  /** The toast left behind when the person closes the loader after success: what happened, linked to the transaction. */
  doneToast?: string;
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


export function TxSheet({ open, onOpenChange, title, review, steps, confirmLabel, success, doneToast, warning, onDone }: Props) {
  const phone = useIsPhone();
  const [states, setStates] = useState<Record<string, State>>({});
  const [hashes, setHashes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"review" | "running" | "done" | "failed">("review");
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
      setPhase("failed");
    } finally {
      running.current = false;
    }
  };

  const body = (
    <div className="tx-body">
      <div className="tx-review">{review}</div>
      {warning ? <div className="tx-warning">{warning}</div> : null}
      {error && phase === "review" ? (
        <p className="tx-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="button" className="btn btn-primary tx-confirm" disabled={phase === "running"} onClick={go}>
        {error ? "Try again" : confirmLabel}
      </button>
    </div>
  );
  const loaderSteps: LoaderStep[] = steps.map((s) => ({
    key: s.key,
    label: s.label,
    state: s.skip ? "skipped" : (states[s.key] ?? "idle"),
    hash: hashes[s.key],
  }));

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} direction={phone ? "bottom" : "right"} dismissible={phase === "review"}>
      <Drawer.Portal>
        <Drawer.Overlay className="tx-overlay" />
        <Drawer.Content className={phone ? "tx-sheet tx-sheet-bottom" : "tx-sheet tx-sheet-right"} aria-describedby={undefined}>
          {phone ? <div className="tx-grip" aria-hidden /> : null}
          <header className="tx-head">
            <Drawer.Title className="tx-title">{title}</Drawer.Title>
            {phase === "review" ? (
              <button type="button" className="icon-btn" onClick={close} aria-label="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                  <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            ) : null}
          </header>
          {body}
          <TxLoader
            open={phase !== "review"}
            phase={phase === "review" ? "running" : phase}
            steps={loaderSteps}
            error={error}
            success={success}
            onRetry={go}
            onBack={() => setPhase("review")}
            onDone={() => {
              if (doneToast) {
                const last = [...steps].reverse().find((st) => hashes[st.key]);
                notify.done(doneToast, last ? hashes[last.key] : undefined);
              }
              close();
            }}
          />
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
