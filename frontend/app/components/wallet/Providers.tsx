import "solariskit/styles.css";

import { SolarisEthereumProvider, darkTheme, lightTheme, useConnectModal } from "solariskit";
import { createContext, use, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { WagmiProvider, useAccount, useSwitchChain } from "wagmi";
import { unichainSepolia } from "../../lib/contracts";
import { wagmiConfig } from "../../lib/wallet";

/* One Connect entry point: solariskit's wallet list. A write action that needs a wallet opens it and resumes after. */

type ConnectCtx = { connect: (resume?: () => void) => void };
const ConnectContext = createContext<ConnectCtx>({ connect: () => {} });
export const useConnect = () => use(ConnectContext);

function ConnectState({ children }: { children: ReactNode }) {
  const resume = useRef<(() => void) | null>(null);
  const { isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const connect = useCallback(
    (r?: () => void) => {
      resume.current = r ?? null;
      openConnectModal?.();
    },
    [openConnectModal],
  );
  // Resume the write action that asked for a wallet, once one is connected.
  useEffect(() => {
    if (isConnected && resume.current) {
      const r = resume.current;
      resume.current = null;
      r();
    }
  }, [isConnected]);
  const ctx = useMemo(() => ({ connect }), [connect]);
  return (
    <ConnectContext value={ctx}>
      <AutoSwitchChain />
      {children}
    </ConnectContext>
  );
}

/* Pawtom lives on Unichain Sepolia: a wallet that connects (or later switches) to any other network is asked to move
   to it straight away (wagmi adds the network to the wallet first if it doesn't know it). Wallets always show their own
   prompt for this; if it is declined, the wrong-network bar under the top bar keeps the same fix one tap away, and
   we don't ask again until the account or network changes. */
function AutoSwitchChain() {
  const { isConnected, chainId, address } = useAccount();
  const { switchChain } = useSwitchChain();
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!isConnected || !chainId || chainId === unichainSepolia.id) return;
    const key = `${address}:${chainId}`;
    if (asked.current === key) return;
    asked.current = key;
    switchChain({ chainId: unichainSepolia.id });
  }, [isConnected, chainId, address, switchChain]);
  return null;
}

/* Theme: solariskit modals in the survey palette. */
const solarisTheme = {
  lightMode: lightTheme({ accentColor: "#3fcff2", accentColorForeground: "#10151c", borderRadius: "medium", fontStack: "system" }),
  darkMode: darkTheme({ accentColor: "#3fcff2", accentColorForeground: "#10151c", borderRadius: "medium", fontStack: "system" }),
};

export function WalletProviders({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <SolarisEthereumProvider theme={solarisTheme} initialChain={unichainSepolia} appInfo={{ appName: "Pawtom" }}>
        <ConnectState>{children}</ConnectState>
      </SolarisEthereumProvider>
    </WagmiProvider>
  );
}
