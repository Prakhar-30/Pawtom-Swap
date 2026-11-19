import { useState } from "react";

/**
 * A read failed: say what, and give the next step now. Automatic retries continue underneath; pressing the button
 * cancels the wait and reads again at once, and shows "Trying…" only for that attempt.
 */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="load-error" role="status">
      <p>Couldn’t read {what} right now. It retries automatically, or you can try now.</p>
      <button
        type="button"
        className="btn btn-sm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          onRetry().finally(() => setBusy(false));
        }}
      >
        {busy ? "Trying…" : "Try again"}
      </button>
    </div>
  );
}
