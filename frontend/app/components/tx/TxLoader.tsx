import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { EXPLORER } from "../../lib/contracts";
import { CatActor } from "../art/CatActor";

// The confirmation loader: a glass modal over everything while a transaction runs, step by step, like a swap
// aggregator's progress view, with the cat acting it out. Working: it grooms (busy, unbothered). Success: alive,
// measured and happy. Failure: Schrödinger's other outcome, crossed eyes and on its side, with the reason and a way
// back. Each step shows its own state (waiting its turn, confirm in wallet, waiting for the block, done, failed) and
// links to its transaction once there is one.

export type StepState = "idle" | "active" | "waiting" | "done" | "error" | "skipped";
export type LoaderStep = { key: string; label: string; state: StepState; hash?: string };

type Props = {
  open: boolean;
  phase: "running" | "done" | "failed";
  steps: LoaderStep[];
  error?: string | null;
  success: ReactNode;
  onRetry: () => void;
  onBack: () => void;
  /** The secondary action after a failure: back to the review sheet, or just close when there is none. */
  backLabel?: string;
  onDone: () => void;
};

function Mark({ state, n }: { state: StepState; n: number }) {
  if (state === "done")
    return (
      <svg viewBox="0 0 24 24" className="tl-mark tl-mark-done" aria-hidden>
        <circle cx="12" cy="12" r="11" />
        <path d="M7 12.5l3.2 3.2L17 9" pathLength={1} />
      </svg>
    );
  if (state === "error")
    return (
      <svg viewBox="0 0 24 24" className="tl-mark tl-mark-error" aria-hidden>
        <circle cx="12" cy="12" r="11" />
        <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />
      </svg>
    );
  if (state === "active" || state === "waiting")
    return (
      <svg viewBox="0 0 24 24" className={`tl-mark tl-mark-${state}`} aria-hidden>
        <circle cx="12" cy="12" r="10" className="tl-track" />
        <circle cx="12" cy="12" r="10" className="tl-arc" pathLength={100} />
      </svg>
    );
  return (
    <span className="tl-mark tl-mark-idle num" aria-hidden>
      {n}
    </span>
  );
}

const SUB: Partial<Record<StepState, string>> = {
  active: "Confirm in your wallet",
  waiting: "Waiting for the block",
  done: "Done",
  error: "Didn't go through",
};

export function TxLoader({ open, phase, steps, error, success, onRetry, onBack, backLabel = "Back to review", onDone }: Props) {
  const shown = steps.filter((s) => s.state !== "skipped");
  const current = shown.find((s) => s.state === "active" || s.state === "waiting");
  const title =
    phase === "done"
      ? null
      : phase === "failed"
        ? "That didn't go through"
        : current?.state === "waiting"
          ? "Waiting for the block"
          : "Confirm in your wallet";
  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="tl-overlay" />
        <Dialog.Content
          className="tl-card"
          data-phase={phase}
          onEscapeKeyDown={(e) => phase === "running" && e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          aria-describedby={undefined}
        >
          <div className="tl-cat" aria-hidden>
            <CatActor mode={phase === "done" ? "happy" : phase === "failed" ? "dead" : "groom"} size="fill" />
          </div>
          {title ? <Dialog.Title className="tl-title">{title}</Dialog.Title> : <Dialog.Title className="visually-hidden">Done</Dialog.Title>}
          {phase === "done" ? <div className="tl-success">{success}</div> : null}
          {phase === "failed" && error ? (
            <p className="tl-error" role="alert">
              {error}
            </p>
          ) : null}
          <ol className="tl-steps" aria-label="Steps" aria-live="polite">
            {shown.map((s, i) => (
              <li key={s.key} data-state={s.state}>
                <Mark state={s.state} n={i + 1} />
                <span className="tl-label">
                  {s.label}
                  {SUB[s.state] && s.state !== "done" ? <span className="tl-sub">{SUB[s.state]}</span> : null}
                </span>
                {s.hash ? (
                  <a className="tl-link" href={`${EXPLORER}/tx/${s.hash}`} target="_blank" rel="noreferrer">
                    View
                  </a>
                ) : null}
              </li>
            ))}
          </ol>
          {phase === "done" ? (
            <button type="button" className="btn btn-primary btn-block" onClick={onDone}>
              Done
            </button>
          ) : phase === "failed" ? (
            <div className="tl-actions">
              <button type="button" className="btn btn-primary" onClick={onRetry}>
                Try again
              </button>
              <button type="button" className="btn" onClick={onBack}>
                {backLabel}
              </button>
            </div>
          ) : (
            <p className="tl-note">Keep this open. Your wallet asks for each step in turn.</p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
