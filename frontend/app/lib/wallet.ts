import { getDefaultConfig } from "solariskit";
import { http } from "wagmi";
import { unichainSepolia } from "./contracts";

export const WC_PROJECT_ID = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID as string | undefined;

/** One wagmi config for every wallet: solariskit's list (browser wallets, WalletConnect, Base). */
export const wagmiConfig = getDefaultConfig({
  appName: "Pawtom",
  appDescription: "Swaps pay for how far they move the price.",
  projectId: WC_PROJECT_ID || "pawtom-no-walletconnect",
  chains: [unichainSepolia],
  transports: { [unichainSepolia.id]: http("https://sepolia.unichain.org", { batch: true }) },
  ssr: true,
});
