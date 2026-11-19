import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { Drawer } from "vaul";
import { useConnectSheet, useSocial } from "./Providers";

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

/** Predictive back: an open sheet owns one history entry, so the system back gesture closes the sheet, not the page. */
function useBackCloses(open: boolean, close: () => void) {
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
}

function XIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 4l16 16M20 4 4 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Body() {
  const social = useSocial();
  const { openWallets } = useConnectSheet();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"start" | "code">("start");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="connect-body">
      {social.enabled ? (
        <>
          <div className="social-row">
            <button type="button" className="btn social-btn" disabled={busy} onClick={() => run(() => social.oauth("twitter"))}>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
                <path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8L17.8 3Zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5Z" fill="currentColor" />
              </svg>
              Continue with X
            </button>
            <button type="button" className="btn social-btn" disabled={busy} onClick={() => run(() => social.oauth("google"))}>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
                <path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3Z" fill="currentColor" opacity=".9" />
                <path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z" fill="currentColor" opacity=".7" />
                <path d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14Z" fill="currentColor" opacity=".5" />
                <path d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6Z" fill="currentColor" opacity=".3" />
              </svg>
              Continue with Google
            </button>
          </div>
          {step === "start" ? (
            <form
              className="email-row"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await social.sendCode(email);
                  setStep("code");
                });
              }}
            >
              <label htmlFor="email" className="visually-hidden">
                Email
              </label>
              <input
                id="email"
                type="email"
                className="text-input"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <button type="submit" className="btn" disabled={busy || !email}>
                Email me a code
              </button>
            </form>
          ) : (
            <form
              className="email-row"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => social.loginWithCode(code));
              }}
            >
              <label htmlFor="otp" className="visually-hidden">
                Code from your email
              </label>
              <input
                id="otp"
                className="text-input tnum otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                placeholder="6-digit code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                autoFocus
                required
              />
              <button type="submit" className="btn btn-primary" disabled={busy || code.length < 6}>
                Sign in
              </button>
            </form>
          )}
          <p className="connect-note">Signing in with X, Google or email creates a Pawtom wallet for you. No extension needed.</p>
          <div className="divider">
            <span>or use a wallet you have</span>
          </div>
        </>
      ) : null}
      <button type="button" className="btn wallet-btn" onClick={openWallets}>
        Choose a wallet
        <span className="wallet-btn-sub">MetaMask, Rabby, Coinbase, WalletConnect and more</span>
      </button>
      {error ? (
        <p className="connect-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="connect-foot">Unichain Sepolia testnet. Test tokens have no value.</p>
    </div>
  );
}

export function ConnectSheet() {
  const { isOpen, close } = useConnectSheet();
  const phone = useIsPhone();
  useBackCloses(isOpen, close);
  const title = "Connect to Pawtom";
  if (phone) {
    return (
      <Drawer.Root open={isOpen} onOpenChange={(o) => !o && close()}>
        <Drawer.Portal>
          <Drawer.Overlay className="sheet-overlay" />
          <Drawer.Content className="sheet" aria-describedby={undefined}>
            <div className="sheet-grip" aria-hidden />
            <Drawer.Title className="sheet-title">{title}</Drawer.Title>
            <Body />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <Dialog.Root open={isOpen} onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content className="dialog" aria-describedby={undefined}>
          <header className="dialog-head">
            <Dialog.Title className="sheet-title">{title}</Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label="Close">
              <XIcon />
            </Dialog.Close>
          </header>
          <Body />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

