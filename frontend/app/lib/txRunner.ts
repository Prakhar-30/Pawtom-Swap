import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { publicClient } from "./chain";
import { catMood } from "./companion";
import { notify } from "./notify";

// A transaction run with no review sheet of its own (the test-token faucet), shown in the same glass loader as a swap.
// One loader is mounted at the root (GlobalTxLoader); runTx() fills it and resolves when the run ends.

export type RunStep = { key: string; label: string; run: () => Promise<`0x${string}` | void> };
type State = "idle" | "active" | "waiting" | "done" | "error" | "skipped";

export type TxRun = {
  steps: RunStep[];
  states: Record<string, State>;
  hashes: Record<string, string>;
  phase: "running" | "done" | "failed";
  error: string | null;
  success: ReactNode;
  doneToast?: string;
  /** Runs as soon as every step has landed (refresh balances), before the person closes the loader. */
  onSuccess?: () => void;
};

let current: TxRun | null = null;
let running = false;
let resolveRun: ((ok: boolean) => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<TxRun>) => {
  if (!current) return;
  current = { ...current, ...patch };
  emit();
};

/** The wallet's wording, turned into what happened and what to do. */
export const errorText = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (/rejected|denied/i.test(m)) return "You cancelled it in your wallet. Nothing was sent.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for gas. Get test ETH from a Unichain Sepolia faucet.";
  return m.split("\n")[0].slice(0, 220);
};

async function go() {
  if (!current || running) return; // one pass at a time
  running = true;
  set({ phase: "running", error: null });
  catMood("pending");
  try {
    for (const s of current!.steps) {
      if (current!.states[s.key] === "done") continue;
      set({ states: { ...current!.states, [s.key]: "active" } });
      const hash = await s.run();
      if (hash) {
        set({ hashes: { ...current!.hashes, [s.key]: hash }, states: { ...current!.states, [s.key]: "waiting" } });
        const rc = await publicClient.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("The transaction reverted on chain.");
      }
      set({ states: { ...current!.states, [s.key]: "done" } });
    }
    set({ phase: "done" });
    catMood("happy");
    current?.onSuccess?.();
  } catch (e) {
    const k = current!.steps.find((s) => current!.states[s.key] === "active" || current!.states[s.key] === "waiting")?.key;
    set({ phase: "failed", error: errorText(e), states: k ? { ...current!.states, [k]: "error" } : current!.states });
    catMood("error");
  } finally {
    running = false;
  }
}

/** Run steps in the glass loader. Resolves true once the person closes it after success, false otherwise. */
export function runTx(opts: { steps: RunStep[]; success: ReactNode; doneToast?: string; onSuccess?: () => void }): Promise<boolean> {
  if (current) return Promise.resolve(false); // one run at a time
  current = { ...opts, states: {}, hashes: {}, phase: "running", error: null };
  emit();
  void go();
  return new Promise((res) => (resolveRun = res));
}

export const txRun = {
  retry: () => void go(),
  /** Close the loader: after success it leaves a toast that links to the last transaction. */
  close() {
    if (!current) return;
    const ok = current.phase === "done";
    if (ok && current.doneToast) {
      const last = [...current.steps].reverse().find((s) => current!.hashes[s.key]);
      notify.done(current.doneToast, last ? current.hashes[last.key] : undefined);
    }
    current = null;
    emit();
    resolveRun?.(ok);
    resolveRun = null;
  },
};

export function useTxRun() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}
