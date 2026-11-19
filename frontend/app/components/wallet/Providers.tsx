import "solariskit/styles.css";

import { SolarisEthereumProvider, darkTheme, lightTheme, useConnectModal } from "solariskit";
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from "react";
import { WagmiProvider, useAccount } from "wagmi";
import { unichainSepolia } from "../../lib/contracts";
import { wagmiConfig } from "../../lib/wallet";

/* One Connect entry point: solariskit's wallet list. A write action that needs a wallet opens it and resumes after. */

type ConnectCtx = { connect: (resume?: () => void) => void };
const ConnectContext = createContext<ConnectCtx>({ connect: () => {} });
export const useConnect = () => useContext(ConnectContext);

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
  return <ConnectContext.Provider value={{ connect }}>{children}</ConnectContext.Provider>;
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
