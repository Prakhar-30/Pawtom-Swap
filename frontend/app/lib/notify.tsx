import { toast } from "sonner";
import { EXPLORER } from "./contracts";

// Every toast goes through here, so they all read and look the same: one short sentence in sentence case, saying what
// happened (a past-tense verb and its object: "Swapped 100 USDC for 0.033 WETH"), with at most one action. They sit
// on the same glass as the transaction loader, with its marks: an ink tick when something went through, a red cross
// when it didn't. Green is never used here; it means "paid to LPs" only.

type Opts = { description?: string; action?: { label: string; onClick: () => void } };

export const notify = {
  /** Something went through. With a transaction hash, the toast links to it. */
  done(message: string, hash?: string, description?: string) {
    toast.success(message, {
      description,
      action: hash ? { label: "View", onClick: () => window.open(`${EXPLORER}/tx/${hash}`, "_blank", "noopener") } : undefined,
    });
  },
  /** A small acknowledgement (copied, a setting changed), optionally with an undo. */
  info(message: string, opts: Opts = {}) {
    toast(message, opts);
  },
  /** Something didn't go through: what happened, and what to do about it. */
  failed(message: string, description?: string) {
    toast.error(message, { description });
  },
};

/** The toast marks: the loader's own step marks, at toast size. */
export const toastIcons = {
  success: (
    <svg viewBox="0 0 24 24" className="tl-mark tl-mark-done" aria-hidden>
      <circle cx="12" cy="12" r="11" />
      <path d="M7 12.5l3.2 3.2L17 9" pathLength={1} />
    </svg>
  ),
  error: (
    <svg viewBox="0 0 24 24" className="tl-mark tl-mark-error" aria-hidden>
      <circle cx="12" cy="12" r="11" />
      <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />
    </svg>
  ),
  loading: (
    <svg viewBox="0 0 24 24" className="tl-mark tl-mark-active" aria-hidden>
      <circle cx="12" cy="12" r="10" className="tl-track" />
      <circle cx="12" cy="12" r="10" className="tl-arc" pathLength={100} />
    </svg>
  ),
};
