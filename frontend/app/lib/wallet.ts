import { getDefaultConfig } from "solariskit";
import { http } from "wagmi";
import { unichainSepolia } from "./contracts";

export const PRIVY_APP_ID = import.meta.env.VITE_PRIVY_APP_ID as string | undefined;
export const WC_PROJECT_ID = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID as string | undefined;

/** One wagmi config for every wallet: solariskit's list (injected, WalletConnect, Base) plus, after social login, the
 *  Privy embedded wallet that PrivyBridge appends as one more connector. */
export const wagmiConfig = getDefaultConfig({
  appName: "Pawtom",
  appDescription: "Swaps pay for how far they move the price.",
  projectId: WC_PROJECT_ID || "pawtom-no-walletconnect",
  chains: [unichainSepolia],
  transports: { [unichainSepolia.id]: http("https://sepolia.unichain.org", { batch: true }) },
  ssr: true,
});
