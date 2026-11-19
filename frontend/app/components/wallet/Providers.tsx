import "solariskit/styles.css";

import { PrivyProvider, useLoginWithEmail, useLoginWithOAuth, useLogout, usePrivy, useWallets } from "@privy-io/react-auth";
import { SolarisEthereumProvider, darkTheme, lightTheme, useConnectModal } from "solariskit";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WagmiProvider, useAccount, useConfig, useConnect, useDisconnect } from "wagmi";
import { injected } from "wagmi/connectors";
import { unichainSepolia } from "../../lib/contracts";
import { PRIVY_APP_ID, wagmiConfig } from "../../lib/wallet";

/* ---------- The Privy bridge: social login → one more wagmi connector, appended (never replacing solariskit's). ---------- */

type Social = {
  enabled: boolean;
  ready: boolean;
  authenticated: boolean;
  oauth: (provider: "twitter" | "google") => Promise<void>;
  sendCode: (email: string) => Promise<void>;
  loginWithCode: (code: string) => Promise<void>;
  logout: () => Promise<void>;
};

const SocialContext = createContext<Social>({
  enabled: false,
  ready: true,
  authenticated: false,
  oauth: async () => {},
  sendCode: async () => {},
  loginWithCode: async () => {},
  logout: async () => {},
});
export const useSocial = () => useContext(SocialContext);

function PrivyBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated } = usePrivy();
  const { wallets } = useWallets();
  const { initOAuth } = useLoginWithOAuth();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  const { logout } = useLogout();
  const config = useConfig();
  const { connectAsync } = useConnect();
  const { isConnected } = useAccount();
  const linked = useRef<string | null>(null);

  useEffect(() => {
    const embedded = wallets.find((w) => w.walletClientType === "privy");
    if (!authenticated || !embedded || isConnected || linked.current === embedded.address) return;
    linked.current = embedded.address;
    (async () => {
      const provider = await embedded.getEthereumProvider();
      const fn = injected({ target: { id: "privy", name: "Pawtom account", provider: provider as never } });
      const existing = config.connectors.find((c) => c.id === "privy");
      // Append, never replace: setState with the existing list plus this one keeps solariskit's wallets available.
      const connector = existing ?? config._internal.connectors.setup(fn);
      if (!existing) config._internal.connectors.setState((list) => [...list, connector]);
      await connectAsync({ connector, chainId: unichainSepolia.id });
    })().catch(() => {
      linked.current = null;
    });
  }, [authenticated, wallets, isConnected, config, connectAsync]);

  const value = useMemo<Social>(
    () => ({
      enabled: true,
      ready,
      authenticated,
      oauth: (provider) => initOAuth({ provider }),
      sendCode: (email) => sendCode({ email }),
      loginWithCode: (code) => loginWithCode({ code }),
      logout,
    }),
    [ready, authenticated, initOAuth, sendCode, loginWithCode, logout],
  );
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

/* ---------- The one Connect sheet: social first, then wallets. Write actions open it and resume afterwards. ---------- */

type ConnectCtx = { open: (resume?: () => void) => void; close: () => void; isOpen: boolean; openWallets: () => void };
const ConnectContext = createContext<ConnectCtx>({ open: () => {}, close: () => {}, isOpen: false, openWallets: () => {} });
export const useConnectSheet = () => useContext(ConnectContext);

function ConnectState({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const resume = useRef<(() => void) | null>(null);
  const { isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const open = useCallback((r?: () => void) => {
    resume.current = r ?? null;
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  // Resume the write action that asked for a wallet, once one is connected.
  useEffect(() => {
    if (isConnected && resume.current) {
      const r = resume.current;
      resume.current = null;
      setOpen(false);
      r();
    }
  }, [isConnected]);
  const openWallets = useCallback(() => {
    setOpen(false);
    openConnectModal?.();
  }, [openConnectModal]);
  return <ConnectContext.Provider value={{ open, close, isOpen, openWallets }}>{children}</ConnectContext.Provider>;
}

export function useDisconnectAll() {
  const { disconnect } = useDisconnect();
  const social = useSocial();
  return async () => {
    disconnect();
    if (social.authenticated) await social.logout();
  };
}

/* ---------- Theme: solariskit modals in the survey palette. ---------- */

const solarisTheme = {
  lightMode: lightTheme({ accentColor: "#1b2420", accentColorForeground: "#eef1ec", borderRadius: "medium", fontStack: "system" }),
  darkMode: darkTheme({ accentColor: "#e3eae6", accentColorForeground: "#0d1412", borderRadius: "medium", fontStack: "system" }),
};

export function WalletProviders({ children }: { children: ReactNode }) {
  const inner = (
    <SolarisEthereumProvider theme={solarisTheme} initialChain={unichainSepolia} appInfo={{ appName: "Pawtom" }}>
      <ConnectState>{children}</ConnectState>
    </SolarisEthereumProvider>
  );
  return (
    <WagmiProvider config={wagmiConfig}>
      {PRIVY_APP_ID ? (
        <PrivyProvider
          appId={PRIVY_APP_ID}
          config={{
            loginMethods: ["twitter", "google", "email"],
            embeddedWallets: { ethereum: { createOnLogin: "users-without-wallets" } },
            supportedChains: [unichainSepolia],
            defaultChain: unichainSepolia,
            appearance: { theme: "light", accentColor: "#1f6a86" },
          }}
        >
          <PrivyBridge>{inner}</PrivyBridge>
        </PrivyProvider>
      ) : (
        inner
      )}
    </WagmiProvider>
  );
}
