import "../../styles/tx.css";

import { txRun, useTxRun } from "../../lib/txRunner";
import { TxLoader, type LoaderStep } from "./TxLoader";

/** The glass loader for runs with no review sheet of their own (the faucet), mounted once at the root. */
export function GlobalTxLoader() {
  const run = useTxRun();
  if (!run) return null;
  const steps: LoaderStep[] = run.steps.map((s) => ({ key: s.key, label: s.label, state: run.states[s.key] ?? "idle", hash: run.hashes[s.key] }));
  return (
    <TxLoader
      open
      phase={run.phase}
      steps={steps}
      error={run.error}
      success={run.success}
      onRetry={txRun.retry}
      onBack={txRun.close}
      backLabel="Close"
      onDone={txRun.close}
    />
  );
}
